import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { ExcecaoUso, SalvarRegras, SimularUso } from '@saude/contracts';
import { type Banco, logs, saude, tpv, uso } from '@saude/db';
import { CONFIG_PADRAO, PRIORIDADE_PADRAO, calcularPrioridade } from '@saude/score-engine';
import { BANCO } from '../../infra/infra.module';
import { SaudeService } from '../saude/saude.service';
import { TpvService } from '../tpv/tpv.service';
import { UsoService } from './uso.service';

/** Página Regras: tudo o que define a saúde, a prioridade e os avisos, num lugar só. */
@Injectable()
export class RegrasService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    private readonly usoService: UsoService,
    private readonly tpvService: TpvService,
    private readonly saudeService: SaudeService,
  ) {}

  async ler() {
    const [score, u, t, excecoes, historico] = await Promise.all([
      this.usoService.configScore(),
      uso.regras(this.db),
      this.tpvService.painel(),
      uso.excecoes(this.db, this.usoService.hoje()),
      uso.historicoConfigScore(this.db),
    ]);
    const { versao, ...pesos } = score;
    const { versao: _v, ...padrao } = CONFIG_PADRAO;
    const { por, em, ...regrasUso } = u;
    return {
      score: pesos,
      score_padrao: padrao,
      versao,
      historico,
      uso: regrasUso,
      uso_por: por,
      uso_em: em,
      tpv: t,
      excecoes_uso: excecoes,
    };
  }

  async emVigor() {
    const [score, u] = await Promise.all([this.usoService.configScore(), uso.regras(this.db)]);
    const { por: _por, em: _em, ...regrasUso } = u;
    return { score, uso: regrasUso };
  }

  async salvar(r: SalvarRegras, por: string) {
    if (r.limites) {
      const { config } = await tpv.carregarRegras(this.db, this.usoService.hoje());
      const { janela, alertaQuedaPct } = config;
      await tpv.salvarConfig(this.db, { janela, alerta_queda_pct: alertaQuedaPct, limites: r.limites }, por);
    }
    if (r.uso) await uso.salvarRegras(this.db, r.uso, por);
    if (r.score) {
      const versao = `painel.${new Date().toISOString().slice(0, 19)}`;
      await uso.salvarConfigScore(this.db, versao, { ...r.score, versao }, por);
    }
    // o nível de uso também pesa na saúde
    if (r.score || r.uso) await this.saudeService.recalcularTudo(0, por);
    const partes = [r.score && 'score de saúde', (r.uso || r.limites) && 'uso e prioridade'].filter(Boolean);
    await logs.gravar(this.db, [
      {
        nivel: 'info',
        origem: 'regras',
        mensagem: `${por} mudou as regras: ${partes.join(', ')}.`,
        enviado_por: por,
      },
    ]);
    return this.ler();
  }

  /** Nível e prioridade de cada empresa: com as regras salvas, e com as do rascunho. */
  async simular(s: SimularUso) {
    const carteira = await uso.carteira(this.db);
    const ids = carteira.map((e) => e.id);
    const atual = await saude.lerSaudeAtual(this.db, 'empresa', ids);
    const scores = new Map(ids.map((id) => [id, atual.get(id)?.score ?? null]));
    const [{ porEmpresa: porTpv }, { porEmpresa: porUso, mes }] = await Promise.all([
      this.tpvService.calcular(scores),
      this.usoService.calcular(s.uso),
    ]);
    const linhas = carteira.map((e) => {
      const score = scores.get(e.id) ?? null;
      const t = porTpv.get(e.id);
      const u = porUso.get(e.id);
      const nivelNovo = s.uso.prioridade_por === 'uso' ? u?.nivel : t?.nivel;
      const nivelAtual = t?.prioridadePor === 'uso' ? t.uso?.nivel : t?.nivel;
      const depois = calcularPrioridade(score, nivelNovo?.peso ?? PRIORIDADE_PADRAO.pesoSemTpv, {
        ...PRIORIDADE_PADRAO,
        limites: s.limites,
      });
      return {
        id: e.id,
        nome: e.nome,
        score,
        indice: u?.indice ?? null,
        transacoes: u?.transacoes ?? null,
        urs: u?.urs ?? null,
        fixo: s.uso.prioridade_por === 'uso' ? !!u?.excecao : !!t?.excecao,
        nivel_antes: nivelAtual?.letra ?? null,
        nivel_depois: nivelNovo?.letra ?? null,
        antes: t?.prioridade ?? depois,
        depois,
      };
    });
    linhas.sort((a, b) => b.depois.valor - a.depois.valor || a.nome.localeCompare(b.nome, 'pt-BR'));
    return {
      mes,
      linhas,
      com_transacoes: linhas.filter((l) => l.transacoes != null).length,
      com_urs: linhas.filter((l) => l.urs != null).length,
    };
  }

  async salvarExcecao(x: ExcecaoUso, por: string) {
    const e = await this.db
      .selectFrom('empresas')
      .select('id')
      .where('id', '=', x.empresa_id)
      .executeTakeFirst();
    if (!e) throw new NotFoundException({ erro: 'empresa_nao_encontrada' });
    if (x.valido_ate && x.valido_ate < this.usoService.hoje())
      throw new BadRequestException({ erro: 'validade_no_passado', mensagem: 'A validade já passou.' });
    await uso.salvarExcecao(this.db, { ...x, valido_ate: x.valido_ate ?? null, criado_por: por });
    await this.saudeService.recalcularTudo(0, por);
    return this.ler();
  }

  async removerExcecao(empresaId: string) {
    if (!(await uso.removerExcecao(this.db, empresaId)))
      throw new NotFoundException({ erro: 'excecao_nao_encontrada' });
    await this.saudeService.recalcularTudo(0, 'painel');
    return this.ler();
  }
}
