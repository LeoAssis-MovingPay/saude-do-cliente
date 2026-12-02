import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { AtualizarConta, AtualizarMinhaConta, NovaConta, TrocarSenha } from '@saude/contracts';
import { type Banco, contas } from '@saude/db';
import type { Chamador } from '../../comum/auth';
import { HASH_FALSO, conferirSenha, hashSenha, senhaProvisoria } from '../../comum/senha';
import { ESCOPOS_DO_PAPEL, hashToken, novoToken } from '../../comum/sessao';
import { CONFIG, type Config } from '../../config/config';
import { EmailService, modeloEmail } from '../../infra/email.service';
import { BANCO } from '../../infra/infra.module';

const HORA = 3_600_000;
const VALIDADE = { convite: 48 * HORA, redefinir_admin: 24 * HORA, esqueci: 1 * HORA };

const JANELA_MS = 15 * 60_000;
const MAX_FALHAS = 10;

@Injectable()
export class ContasService {
  /** Tentativas erradas por IP+e-mail (em memória; reinicia com a API). */
  private readonly falhas = new Map<string, { n: number; desde: number }>();

  constructor(
    @Inject(BANCO) private readonly db: Banco,
    @Inject(CONFIG) private readonly config: Config,
    private readonly email: EmailService,
  ) {}

  private link(token: string) {
    return `${this.config.PAINEL_URL.replace(/\/+$/, '')}/definir-senha?token=${encodeURIComponent(token)}`;
  }

  /** Cria o link de uso único e manda o e-mail. false se o e-mail não saiu. */
  private async enviarLink(
    conta: { id: string; nome: string; email: string },
    tipo: 'convite' | 'redefinir',
    validadeMs: number,
    por: string | null,
  ): Promise<boolean> {
    if (!this.email.configurado) return false;
    const token = novoToken();
    await contas.criarToken(this.db, {
      token_hash: hashToken(token),
      conta_id: conta.id,
      tipo,
      expira_em: new Date(Date.now() + validadeMs),
      criado_por: por,
    });
    const horas = Math.round(validadeMs / HORA);
    const prazo =
      horas >= 24 ? `${Math.round(horas / 24) * 24} horas` : `${horas} hora${horas > 1 ? 's' : ''}`;
    const m =
      tipo === 'convite'
        ? modeloEmail({
            titulo: `Olá, ${conta.nome.split(' ')[0]}: seu acesso ao painel`,
            paragrafos: [
              `${por ?? 'O time de suporte'} criou uma conta para você no painel Saúde dos Clientes, que acompanha a saúde das empresas atendidas pela MovingPay.`,
              `Clique no botão para criar a sua senha. O link vale ${prazo} e funciona uma vez só.`,
            ],
            botao: 'Criar minha senha',
            link: this.link(token),
            rodape: `Você vai entrar com ${conta.email}. Não esperava este e-mail? Pode ignorar.`,
          })
        : modeloEmail({
            titulo: 'Redefinir a senha do painel',
            paragrafos: [
              'Recebemos um pedido para trocar a senha da sua conta no painel Saúde dos Clientes.',
              `Clique no botão para escolher uma senha nova. O link vale ${prazo} e funciona uma vez só; até lá, a senha atual continua valendo.`,
            ],
            botao: 'Escolher nova senha',
            link: this.link(token),
            rodape: 'Não foi você? Ignore este e-mail: nada muda na sua conta.',
          });
    return this.email.enviar(
      conta.email,
      tipo === 'convite'
        ? 'Seu acesso ao painel Saúde dos Clientes'
        : 'Redefinir sua senha · Saúde dos Clientes',
      m.html,
      m.texto,
    );
  }

  private conferirDominio(email: string) {
    const d = this.config.CONTAS_DOMINIO.trim().toLowerCase();
    if (d && !email.toLowerCase().endsWith(`@${d}`))
      throw new BadRequestException({ erro: 'email_fora_do_dominio', mensagem: `Use um e-mail @${d}.` });
  }

  // ---------- login ----------

  async entrar(email: string, senha: string, ip: string | null, navegador: string | null) {
    const chave = `${ip ?? '-'}|${email.toLowerCase()}`;
    const f = this.falhas.get(chave);
    if (f && Date.now() - f.desde < JANELA_MS && f.n >= MAX_FALHAS)
      throw new HttpException(
        { erro: 'muitas_tentativas', mensagem: 'Muitas tentativas. Espere 15 minutos.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );

    const c = await contas.porEmail(this.db, email);
    // confere mesmo sem conta, para o tempo de resposta não revelar quem tem conta
    const ok = await conferirSenha(senha, c?.senha_hash ?? HASH_FALSO);
    if (!c || !ok || !c.ativo) {
      const atual = f && Date.now() - f.desde < JANELA_MS ? f : { n: 0, desde: Date.now() };
      this.falhas.set(chave, { n: atual.n + 1, desde: atual.desde });
      throw new UnauthorizedException({ erro: 'login_invalido', mensagem: 'E-mail ou senha incorretos.' });
    }
    this.falhas.delete(chave);

    const token = novoToken();
    const maxAge = this.config.SESSAO_HORAS * 3600;
    await contas.criarSessao(this.db, {
      token_hash: hashToken(token),
      conta_id: c.id,
      expira_em: new Date(Date.now() + maxAge * 1000),
      ip,
      navegador: navegador?.slice(0, 300) ?? null,
    });
    return {
      token,
      maxAge,
      conta: await this.eu({
        nome: c.nome,
        escopos: [],
        conta: { id: c.id, email: c.email, papel: c.papel, trocar_senha: c.trocar_senha },
      }),
    };
  }

  sair(sessao: string) {
    return contas.encerrarSessao(this.db, sessao);
  }

  /** Quem está usando o painel. Token de serviço aparece como conta "token" com os escopos dele. */
  async eu(ch: Chamador) {
    if (!ch.conta) {
      return {
        id: null,
        nome: ch.nome,
        email: null,
        foto: null,
        papel: ch.escopos.includes('painel:write') ? ('admin' as const) : ('usuario' as const),
        trocar_senha: false,
        via: 'token' as const,
        escopos: ch.escopos,
      };
    }
    const c = await contas.obter(this.db, ch.conta.id);
    if (!c) throw new UnauthorizedException({ erro: 'nao_autenticado' });
    return { ...c, via: 'sessao' as const, escopos: ESCOPOS_DO_PAPEL[c.papel] };
  }

  async atualizarEu(ch: Chamador, m: AtualizarMinhaConta) {
    if (!ch.conta) throw new BadRequestException({ erro: 'so_com_login' });
    await contas.atualizar(this.db, ch.conta.id, m);
    return this.eu(ch);
  }

  async trocarSenha(ch: Chamador, t: TrocarSenha) {
    if (!ch.conta || !ch.sessao) throw new BadRequestException({ erro: 'so_com_login' });
    const h = await contas.senhaHash(this.db, ch.conta.id);
    if (!h || !(await conferirSenha(t.atual, h)))
      throw new BadRequestException({ erro: 'senha_atual_errada', mensagem: 'A senha atual não confere.' });
    if (t.atual === t.nova)
      throw new BadRequestException({ erro: 'senha_igual', mensagem: 'Escolha uma senha nova.' });
    await contas.atualizar(this.db, ch.conta.id, {
      senha_hash: await hashSenha(t.nova),
      trocar_senha: false,
    });
    // outras sessões (outro navegador) saem; esta continua
    await contas.encerrarSessoesDaConta(this.db, ch.conta.id, ch.sessao);
    return { ok: true };
  }

  // ---------- links por e-mail (público) ----------

  /** Esqueci minha senha: responde sempre igual, exista a conta ou não. */
  async esqueci(email: string, ip: string | null) {
    const chave = `esqueci|${ip ?? '-'}`;
    const f = this.falhas.get(chave);
    const atual = f && Date.now() - f.desde < JANELA_MS ? f : { n: 0, desde: Date.now() };
    if (atual.n >= 5)
      throw new HttpException(
        { erro: 'muitas_tentativas', mensagem: 'Muitos pedidos. Espere 15 minutos.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    this.falhas.set(chave, { n: atual.n + 1, desde: atual.desde });
    if (!this.email.configurado) return { ok: true, email_configurado: false };
    const c = await contas.porEmail(this.db, email);
    if (c?.ativo) await this.enviarLink(c, 'redefinir', VALIDADE.esqueci, null);
    return { ok: true, email_configurado: true };
  }

  /** Para a tela do link: de quem é e se ainda vale. */
  async lerLink(token: string) {
    const t = await contas.lerToken(this.db, hashToken(token));
    if (!t)
      throw new NotFoundException({
        erro: 'link_invalido',
        mensagem: 'Este link já foi usado ou venceu. Peça outro.',
      });
    return { nome: t.nome, email: t.email, tipo: t.tipo };
  }

  /** Cria/troca a senha pelo link e já entra (devolve a sessão nova). */
  async definirSenha(token: string, senha: string, ip: string | null, navegador: string | null) {
    const h = hashToken(token);
    const t = await contas.lerToken(this.db, h);
    if (!t || !(await contas.usarToken(this.db, h)))
      throw new BadRequestException({
        erro: 'link_invalido',
        mensagem: 'Este link já foi usado ou venceu. Peça outro.',
      });
    await contas.atualizar(this.db, t.conta_id, { senha_hash: await hashSenha(senha), trocar_senha: false });
    await contas.encerrarSessoesDaConta(this.db, t.conta_id);
    const s = novoToken();
    const maxAge = this.config.SESSAO_HORAS * 3600;
    await contas.criarSessao(this.db, {
      token_hash: hashToken(s),
      conta_id: t.conta_id,
      expira_em: new Date(Date.now() + maxAge * 1000),
      ip,
      navegador: navegador?.slice(0, 300) ?? null,
    });
    const c = await contas.obter(this.db, t.conta_id);
    return {
      token: s,
      maxAge,
      conta: { ...c, via: 'sessao' as const, escopos: ESCOPOS_DO_PAPEL[c?.papel ?? 'usuario'] },
    };
  }

  /** Para a tela de login e a gerência saberem se o e-mail está ligado. */
  emailConfigurado() {
    return this.email.configurado;
  }

  // ---------- gerência (admin) ----------

  listar() {
    return contas.listar(this.db);
  }

  async criar(n: NovaConta, por: Chamador) {
    this.conferirDominio(n.email);
    if (await contas.porEmail(this.db, n.email))
      throw new ConflictException({
        erro: 'email_ja_cadastrado',
        mensagem: 'Já existe uma conta com esse e-mail.',
      });
    // com e-mail configurado e sem senha digitada: convite por e-mail (a pessoa cria a senha pelo link)
    const porEmail = !n.senha && this.email.configurado;
    const provisoria = n.senha || porEmail ? null : senhaProvisoria();
    const conta = await contas.criar(this.db, {
      nome: n.nome,
      email: n.email,
      papel: n.papel,
      foto: n.foto ?? null,
      // convite: senha aleatória que ninguém conhece, até a pessoa criar a dela
      senha_hash: await hashSenha(n.senha ?? provisoria ?? novoToken()),
      // senha definida pelo admin também é provisória: a pessoa troca no primeiro acesso
      trocar_senha: !porEmail,
      criado_por: por.nome,
    });
    if (porEmail) {
      if (await this.enviarLink(conta, 'convite', VALIDADE.convite, por.nome))
        return { conta, convite_enviado: true, senha_provisoria: null };
      // e-mail falhou: plano B, senha provisória na tela
      const s = senhaProvisoria();
      await contas.atualizar(this.db, conta.id, { senha_hash: await hashSenha(s), trocar_senha: true });
      return {
        conta,
        convite_enviado: false,
        senha_provisoria: s,
        aviso: 'O e-mail não saiu; passe a senha provisória.',
      };
    }
    return { conta, convite_enviado: false, senha_provisoria: provisoria };
  }

  async atualizar(id: string, m: AtualizarConta, por: Chamador) {
    const atual = await contas.obter(this.db, id);
    if (!atual) throw new NotFoundException({ erro: 'conta_nao_encontrada' });
    if (m.email && m.email !== atual.email) {
      this.conferirDominio(m.email);
      const outra = await contas.porEmail(this.db, m.email);
      if (outra && outra.id !== id) throw new ConflictException({ erro: 'email_ja_cadastrado' });
    }
    const eu = por.conta?.id === id;
    if (eu && m.ativo === false)
      throw new BadRequestException({
        erro: 'nao_pode_desativar_a_si',
        mensagem: 'Você não pode desativar a própria conta.',
      });
    const perdeAdmin = atual.papel === 'admin' && atual.ativo && (m.papel === 'usuario' || m.ativo === false);
    if (perdeAdmin && (await contas.adminsAtivos(this.db)) <= 1)
      throw new BadRequestException({
        erro: 'ultimo_admin',
        mensagem: 'É o último admin ativo: crie outro antes.',
      });
    const r = await contas.atualizar(this.db, id, m);
    if (m.ativo === false || m.papel)
      await contas.encerrarSessoesDaConta(this.db, id, eu ? por.sessao : undefined);
    return r;
  }

  /** Gera senha provisória, obriga a troca no próximo acesso e derruba as sessões da conta. */
  async redefinirSenha(id: string, por?: Chamador) {
    const atual = await contas.obter(this.db, id);
    if (!atual) throw new NotFoundException({ erro: 'conta_nao_encontrada' });
    // com e-mail: manda o link e não mexe na senha atual até a pessoa usar o link
    if (
      this.email.configurado &&
      (await this.enviarLink(atual, 'redefinir', VALIDADE.redefinir_admin, por?.nome ?? null))
    )
      return { email_enviado: true, senha_provisoria: null };
    const provisoria = senhaProvisoria();
    await contas.atualizar(this.db, id, { senha_hash: await hashSenha(provisoria), trocar_senha: true });
    await contas.encerrarSessoesDaConta(this.db, id);
    return {
      email_enviado: false,
      senha_provisoria: provisoria,
      aviso: this.email.configurado ? 'O e-mail não saiu; passe a senha provisória.' : undefined,
    };
  }

  async encerrarSessoes(id: string, por: Chamador) {
    await contas.encerrarSessoesDaConta(this.db, id, por.conta?.id === id ? por.sessao : undefined);
    return { ok: true };
  }
}
