import { DIAS_PARADA, INTERVALOS_ENCERRAR_H, INTERVALOS_ROTINA, type RegrasSuporte } from '@saude/contracts';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAdmin } from '../../api/conta';
import {
  type TelaRegras,
  idade,
  useDescartarCandidato,
  useEncerrarAgora,
  useIncluirNaEquipe,
  useRegras,
  useRodarAgora,
  useSalvarRegras,
  useTirarDaEquipe,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
import { CabecalhoTopico, CartaoResumo, type ItemMenu, MenuRegras } from '../../componentes/regras/pecas';
import { mensagemErro } from '../../componentes/suporte/comum';

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const HORAS = Array.from({ length: 25 }, (_, h) => h);
const hora = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** O que o time decide sobre a rotina que lê o WhatsApp: quem é da equipe, o que é demanda e quando ela roda. */
export function Regras() {
  const q = useRegras();
  const admin = useAdmin();
  return (
    <>
      <header>
        <span className="suave" style={{ fontSize: 13 }}>
          Suporte
        </span>
        <h1>Regras do Suporte</h1>
        <p className="suave" style={{ margin: '4px 0 0', maxWidth: 760 }}>
          Como o painel lê o WhatsApp e decide o que é demanda. O que você mudar aqui vale na próxima rodada,
          sem mexer no servidor.
        </p>
      </header>
      {!admin && (
        <p className="aviso-leitura" role="note">
          Você vê as regras, mas só administradores do painel podem mudar.
        </p>
      )}
      {q.isLoading ? (
        <Carregando />
      ) : q.error || !q.data ? (
        <Falha erro={q.error} />
      ) : (
        <Conteudo d={q.data} admin={admin} />
      )}
    </>
  );
}

const TOPICOS = [
  { id: 'equipe', nome: 'Quem é do time', grupo: 'O que é lido' },
  { id: 'demanda', nome: 'O que vira demanda' },
  { id: 'criticos', nome: 'Casos críticos' },
  { id: 'massa', nome: 'Problema em massa' },
  { id: 'rotina', nome: 'Horário da leitura', grupo: 'Quando roda' },
  { id: 'encerramento', nome: 'Encerrar o que acabou' },
  { id: 'links', nome: 'Link das conversas', grupo: 'Ligações' },
] as const;
type Topico = (typeof TOPICOS)[number]['id'];

const minutos = (m: number) =>
  m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
/** "todos os dias", "seg a sex" ou a lista. */
function diasPorExtenso(dias: number[]): string {
  const d = [...dias].sort().join('');
  if (d === '0123456') return 'todos os dias';
  if (d === '12345') return 'de segunda a sexta';
  if (d === '123456') return 'de segunda a sábado';
  return (
    [...dias]
      .sort()
      .map((x) => DIAS[x]?.toLowerCase())
      .join(', ') || 'nenhum dia'
  );
}
const horarioPorExtenso = (r: RegrasSuporte['rotina']) =>
  r.inicio_h === 0 && r.fim_h === 24 ? 'o dia todo' : `das ${hora(r.inicio_h)} às ${hora(r.fim_h)}`;

/** Como está cada tópico, em poucas palavras. */
const RESUMO: Record<Topico, (d: TelaRegras) => string> = {
  equipe: (d) =>
    d.candidatos.length
      ? `${d.equipe.length} telefones, ${d.candidatos.length} para confirmar`
      : `${d.equipe.length} telefones`,
  demanda: (d) => `parado há ${minutos(d.regras.demanda.espera_min)}`,
  criticos: (d) => (d.regras.criticos.registradora ? 'entram na Triagem' : 'desligado'),
  massa: (d) => `${d.regras.massa.empresas} empresas no mesmo dia`,
  rotina: ({ regras: { rotina: r } }) => (r.ativa ? `a cada ${minutos(r.intervalo_min)}` : 'desligada'),
  encerramento: ({ regras: { encerramento: e } }) => (e.ativa ? `a cada ${e.intervalo_h} h` : 'desligado'),
  links: (d) => d.regras.links.chatwoot.replace(/^https?:\/\//, ''),
};

/** Um tópico por vez. O formulário é um só: dá para mudar de tópico sem perder o que ainda não foi salvo. */
function Conteudo({ d, admin }: { d: TelaRegras; admin: boolean }) {
  const [params, setParams] = useSearchParams();
  const topico = TOPICOS.find((t) => t.id === params.get('topico'))?.id ?? null;
  const [mudados, setMudados] = useState<Topico[]>([]);
  const rodar = useRodarAgora();
  const encerrar = useEncerrarAgora();
  const abrir = (id: string) => setParams(id === 'inicio' ? {} : { topico: id }, { replace: true });
  const itens: ItemMenu[] = [
    { id: 'inicio', nome: 'Visão geral', resumo: 'como está tudo hoje' },
    ...TOPICOS.map((t) => ({
      id: t.id,
      nome: t.nome,
      grupo: 'grupo' in t ? t.grupo : undefined,
      resumo: RESUMO[t.id](d),
      marca: mudados.includes(t.id) ? 'não salvo' : undefined,
    })),
  ];
  return (
    <div className="regras-pagina">
      <MenuRegras itens={itens} atual={topico ?? 'inicio'} aoEscolher={abrir} />
      <div className="regras-conteudo">
        {!topico && <VisaoDoSuporte d={d} abrir={abrir} />}
        {topico === 'rotina' && (
          <Rodada ultima={d.ultima_rodada} pedida={d.rodada_pedida} rodar={rodar} espera={5} />
        )}
        {topico === 'encerramento' && (
          <Rodada ultima={d.ultima_revisao} pedida={d.revisao_pedida} rodar={encerrar} espera={15} />
        )}
        {topico === 'equipe' && <Equipe d={d} admin={admin} />}
        <Formulario d={d} admin={admin} topico={topico} aoMudar={setMudados} />
      </div>
    </div>
  );
}

function VisaoDoSuporte({ d, abrir }: { d: TelaRegras; abrir: (id: string) => void }) {
  const { demanda, rotina, encerramento, massa } = d.regras;
  const orientacoes = [demanda.considerar, demanda.nao_considerar, demanda.prioridades].filter(
    Boolean,
  ).length;
  const ha = (v: string | null) => (v ? `há ${idade(v)}` : 'ainda não rodou');
  return (
    <>
      <CabecalhoTopico titulo="Visão geral">
        O servidor lê o WhatsApp de tempos em tempos. Quem ficou sem resposta vai para Sem resposta, e o que o
        Grok entende como pedido vai para a Triagem. Nada segue para o Jira sem uma pessoa.
      </CabecalhoTopico>
      {d.candidatos.length > 0 && (
        <p className="aviso-leitura" role="note">
          {d.candidatos.length === 1
            ? '1 pessoa parece ser do time e ainda não foi confirmada.'
            : `${d.candidatos.length} pessoas parecem ser do time e ainda não foram confirmadas.`}{' '}
          Enquanto isso, a resposta delas conta como mensagem de cliente.{' '}
          <button type="button" className="botao-link" onClick={() => abrir('equipe')}>
            Confirmar
          </button>
        </p>
      )}
      <div className="regras-grade">
        <CartaoResumo
          titulo="Leitura do WhatsApp"
          sobre="Atualiza Sem resposta e Triagem."
          linhas={[
            ['Situação', rotina.ativa ? 'Ligada' : 'Desligada'],
            [
              'Roda',
              `a cada ${minutos(rotina.intervalo_min)}, ${diasPorExtenso(rotina.dias)}, ${horarioPorExtenso(rotina)}`,
            ],
            ['Última', ha(d.ultima_rodada)],
          ]}
          aoAbrir={() => abrir('rotina')}
        />
        <CartaoResumo
          titulo="Encerramento"
          sobre="Tira das listas o que já foi resolvido."
          linhas={[
            ['Situação', encerramento.ativa ? 'Ligado' : 'Desligado'],
            ['Demandas', ENCERRAR_DEMANDAS.find(([id]) => id === encerramento.demandas)?.[1].toLowerCase()],
            ['Última', ha(d.ultima_revisao)],
          ]}
          aoAbrir={() => abrir('encerramento')}
        />
        <CartaoResumo
          titulo="O que vira demanda"
          sobre="O critério para um pedido ir à Triagem."
          linhas={[
            ['Pedido parado há', minutos(demanda.espera_min)],
            ['Promessa sem retorno', demanda.promessas ? 'conta' : 'não conta'],
            ['Orientações ao Grok', orientacoes ? `${orientacoes} de 3 escritas` : 'só os critérios padrão'],
          ]}
          aoAbrir={() => abrir('demanda')}
        />
        <CartaoResumo
          titulo="Problema em massa"
          sobre="O mesmo assunto em vários clientes no dia."
          linhas={[
            ['Avisa com', `${massa.empresas} empresas`],
            ['Vira em massa com', `mais de ${massa.demandas} demandas`],
          ]}
          aoAbrir={() => abrir('massa')}
        />
      </div>
    </>
  );
}

function Rodada({
  ultima,
  pedida,
  rodar,
  espera,
}: {
  ultima: string | null;
  pedida: boolean;
  rodar: ReturnType<typeof useRodarAgora>;
  /** De quantos em quantos minutos o servidor pergunta se tem pedido. */
  espera: number;
}) {
  return (
    <section className="cartao linha entre" style={{ gap: 12 }}>
      <div>
        <strong>{ultima ? `Última rodada há ${idade(ultima)}` : 'A rotina ainda não rodou'}</strong>
        <p className="suave" style={{ margin: '2px 0 0', fontSize: 13 }} role="status">
          {pedida
            ? `Rodada pedida: começa em até ${espera} minutos.`
            : '"Rodar agora" vale mesmo com a rotina pausada ou fora do horário.'}
        </p>
        {rodar.error && <p className="erro">{mensagemErro(rodar.error)}</p>}
      </div>
      <button
        type="button"
        className="botao"
        disabled={pedida || rodar.isPending}
        onClick={() => rodar.mutate()}
      >
        Rodar agora
      </button>
    </section>
  );
}

function Equipe({ d, admin }: { d: TelaRegras; admin: boolean }) {
  const incluir = useIncluirNaEquipe();
  const tirar = useTirarDaEquipe();
  const descartar = useDescartarCandidato();
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const erro = incluir.error ?? tirar.error ?? descartar.error;
  const ocupado = incluir.isPending || tirar.isPending || descartar.isPending;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    incluir.mutate(
      { nome, telefone },
      {
        onSuccess: () => {
          setNome('');
          setTelefone('');
        },
      },
    );
  };
  return (
    <section className="cartao regras-secao">
      <div>
        <h2>Quem é do time</h2>
        <p className="suave">
          Mensagem destes telefones conta como resposta do suporte, mesmo quando a pessoa responde pelo
          próprio WhatsApp no grupo. Mudou aqui, a rotina relê os últimos 7 dias.
        </p>
      </div>
      {!!d.candidatos.length && (
        <div className="regras-candidatos">
          <h3>São do time? ({d.candidatos.length})</h3>
          <p className="suave">Falam em mais de um grupo de cliente.</p>
          {d.candidatos.map((c) => (
            <div key={c.telefone} className="linha-simples">
              <div className="linha-simples-texto">
                <span>
                  <strong>{c.nome ?? 'Sem nome'}</strong> <span className="suave">{c.telefone}</span>
                </span>
                <span className="suave">
                  {c.grupos} grupos: {c.exemplos.join(', ')}
                  {c.grupos > c.exemplos.length ? '…' : ''}
                </span>
              </div>
              {admin && (
                <div className="linha linha-simples-acoes">
                  <button
                    type="button"
                    className="botao botao-pequeno"
                    disabled={ocupado}
                    onClick={() => descartar.mutate({ telefone: c.telefone })}
                  >
                    Não é
                  </button>
                  <button
                    type="button"
                    className="botao botao-pequeno primario"
                    disabled={ocupado}
                    onClick={() => incluir.mutate({ telefone: c.telefone, nome: c.nome ?? c.telefone })}
                  >
                    É do time
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <ul className="regras-equipe">
        {d.equipe.map((p) => (
          <li key={p.telefone}>
            <span>
              <strong>{p.nome ?? 'Número do suporte'}</strong> <span className="suave">{p.telefone}</span>
            </span>
            {p.origem === 'config' ? (
              <span className="suave" title="Vem de SUPORTE_TELEFONES no .env do painel">
                fixo
              </span>
            ) : (
              admin && (
                <button
                  type="button"
                  className="botao-link"
                  disabled={ocupado}
                  onClick={() => tirar.mutate({ telefone: p.telefone })}
                >
                  Tirar
                </button>
              )
            )}
          </li>
        ))}
        {!d.equipe.length && <li className="suave">Ninguém cadastrado ainda.</li>}
      </ul>
      {admin && (
        <form className="linha" style={{ gap: 8 }} onSubmit={enviar}>
          <input
            className="campo"
            aria-label="Nome do colega"
            placeholder="Nome"
            required
            maxLength={120}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
          <input
            className="campo"
            aria-label="Telefone com DDD"
            placeholder="(14) 99999-0000"
            type="tel"
            required
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
          />
          <button type="submit" className="botao" disabled={ocupado}>
            Incluir
          </button>
        </form>
      )}
      {erro && <p className="erro">{mensagemErro(erro)}</p>}
    </section>
  );
}

function Marcar({
  marcado,
  aoMudar,
  titulo,
  children,
}: { marcado: boolean; aoMudar: (v: boolean) => void; titulo: string; children: ReactNode }) {
  return (
    <label className="regras-marcar">
      <input type="checkbox" checked={marcado} onChange={(e) => aoMudar(e.target.checked)} />
      <span>
        <strong>{titulo}</strong>
        <span className="suave">{children}</span>
      </span>
    </label>
  );
}

const TEXTOS = [
  [
    'considerar',
    'O que é demanda',
    'Ex.: pedido de relatório é sempre demanda, mesmo quando já demos um prazo.',
  ],
  [
    'nao_considerar',
    'O que não é demanda',
    'Ex.: conversa sobre contrato ou comercial; aviso de manutenção que o cliente repassa.',
  ],
  ['prioridades', 'Como escolher a prioridade', 'Ex.: tudo que envolve repasse é crítica.'],
] as const;

const ENCERRAR_DEMANDAS = [
  ['sugerir', 'Só sugerir', 'Aparece "Parece resolvida" no card e uma pessoa conclui.'],
  [
    'sem_dono',
    'Concluir as que não têm dono',
    'As que têm dono só recebem a sugestão: quem decide é a pessoa.',
  ],
  ['todas', 'Concluir todas', 'Inclusive as que têm dono. O motivo fica na linha do tempo.'],
] as const;

const NUMERO_RUIM = (v: number, min: number, max: number) => !Number.isInteger(v) || v < min || v > max;

function Formulario({
  d,
  admin,
  topico,
  aoMudar,
}: { d: TelaRegras; admin: boolean; topico: Topico | null; aoMudar: (t: Topico[]) => void }) {
  const [r, setR] = useState<RegrasSuporte>(d.regras);
  const salvar = useSalvarRegras();
  const salvo = JSON.stringify(d.regras);
  // outra pessoa salvou: atualiza. A releitura de rotina devolve o mesmo texto e não apaga o que está sendo digitado
  useEffect(() => setR(JSON.parse(salvo) as RegrasSuporte), [salvo]);
  const mudou = JSON.stringify(r) !== salvo;
  const demanda = (x: Partial<RegrasSuporte['demanda']>) =>
    setR((a) => ({ ...a, demanda: { ...a.demanda, ...x } }));
  const rotina = (x: Partial<RegrasSuporte['rotina']>) =>
    setR((a) => ({ ...a, rotina: { ...a.rotina, ...x } }));
  const massa = (x: Partial<RegrasSuporte['massa']>) => setR((a) => ({ ...a, massa: { ...a.massa, ...x } }));
  const criticos = (x: Partial<RegrasSuporte['criticos']>) =>
    setR((a) => ({ ...a, criticos: { ...a.criticos, ...x } }));
  const encerramento = (x: Partial<RegrasSuporte['encerramento']>) =>
    setR((a) => ({ ...a, encerramento: { ...a.encerramento, ...x } }));
  const links = (x: Partial<RegrasSuporte['links']>) => setR((a) => ({ ...a, links: { ...a.links, ...x } }));
  const horarioRuim = r.rotina.inicio_h >= r.rotina.fim_h;
  // o campo com problema pode estar em outro tópico: a frase diz qual
  const problema = NUMERO_RUIM(r.demanda.espera_min, 5, 1440)
    ? 'O que vira demanda: a espera vai de 5 a 1440 minutos.'
    : horarioRuim
      ? 'Horário da leitura: o início tem que ser antes do fim.'
      : !r.rotina.dias.length
        ? 'Horário da leitura: escolha pelo menos um dia.'
        : NUMERO_RUIM(r.massa.demandas, 2, 500) || NUMERO_RUIM(r.massa.empresas, 2, 100)
          ? 'Problema em massa: use de 2 a 500 demandas e de 2 a 100 empresas.'
          : NUMERO_RUIM(r.criticos.voltar_dias, 0, 60)
            ? 'Casos críticos: use de 0 a 60 dias.'
            : null;
  const secoes = (['demanda', 'criticos', 'rotina', 'encerramento', 'massa', 'links'] as const)
    .filter((k) => JSON.stringify(r[k]) !== JSON.stringify(d.regras[k]))
    .join();
  useEffect(() => aoMudar(secoes ? (secoes.split(',') as Topico[]) : []), [secoes, aoMudar]);

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate(r);
      }}
    >
      <fieldset disabled={!admin} className="regras-form">
        <section className="cartao regras-secao" hidden={topico !== 'demanda'}>
          <div>
            <h2>O que vira demanda pendente</h2>
            <p className="suave">
              Tudo que a rotina encontra cai na Triagem, para alguém aceitar ou descartar.
            </p>
          </div>
          <label className="regras-numero">
            Pedido do cliente parado há
            <input
              className="campo"
              type="number"
              required
              min={5}
              max={1440}
              value={r.demanda.espera_min}
              onChange={(e) => demanda({ espera_min: e.target.valueAsNumber })}
            />
            minutos
          </label>
          {!NUMERO_RUIM(r.demanda.espera_min, 5, 1440) && (
            <p className="exemplo-regra">
              <strong>Exemplo:</strong> pedido das 14:00 sem resposta vira demanda a partir das{' '}
              {new Date(Date.UTC(2026, 0, 1, 14, r.demanda.espera_min)).toISOString().slice(11, 16)}
              {r.demanda.espera_min >= 600 && ' do dia seguinte'}.
            </p>
          )}
          <Marcar
            titulo="Contar promessa sem retorno"
            marcado={r.demanda.promessas}
            aoMudar={(promessas) => demanda({ promessas })}
          >
            Respondemos só "vou verificar" e ninguém voltou.
          </Marcar>
          <div>
            <h3>Orientações para o Grok</h3>
            <p className="suave">
              Escreva como explicaria para um colega novo. Em branco, valem os critérios padrão.
            </p>
          </div>
          {TEXTOS.map(([campo, rotulo, exemplo]) => (
            <label key={campo} className="rotulo-campo">
              {rotulo}
              <textarea
                className="campo area"
                rows={3}
                maxLength={3000}
                placeholder={exemplo}
                value={r.demanda[campo]}
                onChange={(e) => demanda({ [campo]: e.target.value })}
              />
            </label>
          ))}
        </section>

        <section className="cartao regras-secao" hidden={topico !== 'rotina'}>
          <div>
            <h2>Horário da leitura</h2>
            <p className="suave">De quanto em quanto tempo o servidor lê o WhatsApp.</p>
          </div>
          <Marcar titulo="Rotina ligada" marcado={r.rotina.ativa} aoMudar={(ativa) => rotina({ ativa })}>
            Desligada, Sem resposta e Triagem param de atualizar.
          </Marcar>
          <Marcar titulo="Criar demandas com o Grok" marcado={r.rotina.ia} aoMudar={(ia) => rotina({ ia })}>
            Desligado, só atualiza a tela Sem resposta, sem usar IA.
          </Marcar>
          <div className="linha regras-numero">
            <label>
              A cada{' '}
              <select
                className="campo"
                value={r.rotina.intervalo_min}
                onChange={(e) => rotina({ intervalo_min: Number(e.target.value) })}
              >
                {INTERVALOS_ROTINA.map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              das{' '}
              <select
                className="campo"
                value={r.rotina.inicio_h}
                onChange={(e) => rotina({ inicio_h: Number(e.target.value) })}
              >
                {HORAS.slice(0, 24).map((h) => (
                  <option key={h} value={h}>
                    {hora(h)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              às{' '}
              <select
                className="campo"
                value={r.rotina.fim_h}
                onChange={(e) => rotina({ fim_h: Number(e.target.value) })}
              >
                {HORAS.slice(1).map((h) => (
                  <option key={h} value={h}>
                    {hora(h)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="linha" style={{ gap: 6 }} role="group" aria-label="Dias da semana">
            {DIAS.map((nome, i) => {
              const ativo = r.rotina.dias.includes(i);
              return (
                <button
                  key={nome}
                  type="button"
                  className={`pilula ${ativo ? 'ativa' : ''}`}
                  aria-pressed={ativo}
                  onClick={() =>
                    rotina({
                      dias: ativo ? r.rotina.dias.filter((x) => x !== i) : [...r.rotina.dias, i].sort(),
                    })
                  }
                >
                  {nome}
                </button>
              );
            })}
          </div>
          <p className="exemplo-regra">
            {r.rotina.ativa
              ? `Vai rodar a cada ${minutos(r.rotina.intervalo_min)}, ${diasPorExtenso(r.rotina.dias)}, ${horarioPorExtenso(r.rotina)}. Fora disso, só com "Rodar agora".`
              : 'Desligada: só roda com "Rodar agora".'}
          </p>
        </section>

        <section className="cartao regras-secao" hidden={topico !== 'encerramento'}>
          <div>
            <h2>Encerrar o que já acabou</h2>
            <p className="suave">
              Uma rotina separada relê o que está parado, nos mesmos dias e horário da leitura.
            </p>
          </div>
          <Marcar
            titulo="Encerramento ligado"
            marcado={r.encerramento.ativa}
            aoMudar={(ativa) => encerramento({ ativa })}
          >
            Tira de Sem resposta quem já foi respondido ou só agradeceu. Se o cliente escrever de novo, volta.
          </Marcar>
          <Marcar
            titulo="Usar o Grok nos casos que não são óbvios"
            marcado={r.encerramento.ia}
            aoMudar={(ia) => encerramento({ ia })}
          >
            Necessário para as demandas. Desligado, só encerra conversas com resposta ou agradecimento claros.
          </Marcar>
          <label className="regras-numero">
            Roda a cada
            <select
              className="campo"
              value={r.encerramento.intervalo_h}
              onChange={(e) => encerramento({ intervalo_h: Number(e.target.value) })}
            >
              {INTERVALOS_ENCERRAR_H.map((h) => (
                <option key={h} value={h}>
                  {h} h
                </option>
              ))}
            </select>
          </label>
          <label className="regras-numero">
            Sem resposta parada há
            <select
              className="campo"
              value={r.encerramento.dias_parada}
              onChange={(e) => encerramento({ dias_parada: Number(e.target.value) })}
            >
              {DIAS_PARADA.map((n) => (
                <option key={n} value={n}>
                  {n ? `${n} dias ou mais: encerrar` : 'qualquer tempo: não encerrar'}
                </option>
              ))}
            </select>
          </label>
          <div
            role="radiogroup"
            aria-label="Demanda que parece resolvida"
            style={{ display: 'grid', gap: 10 }}
          >
            <h3>Demanda que parece resolvida</h3>
            {ENCERRAR_DEMANDAS.map(([id, nome, nota]) => (
              <label key={id} className="regras-marcar">
                <input
                  type="radio"
                  name="encerrar_demandas"
                  checked={r.encerramento.demandas === id}
                  onChange={() => encerramento({ demandas: id })}
                />
                <span>
                  <strong>{nome}</strong>
                  <span className="suave">{nota}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className="cartao regras-secao" hidden={topico !== 'criticos'}>
          <div>
            <h2>Casos críticos</h2>
            <p className="suave">
              O que é grave no painel de Saúde entra sozinho na Triagem, já preenchido com motivo, números e
              próximo passo. Não repete enquanto a demanda estiver aberta.
            </p>
          </div>
          <label className="regras-marcar">
            <input
              type="checkbox"
              checked={r.criticos.registradora}
              onChange={(e) => criticos({ registradora: e.target.checked })}
            />
            <span>
              <strong>Registradora</strong>
              <span className="suave">
                Credencial recusada, cliente sem token, URs paradas ou vendas sem UR. O limite de cada um fica
                em Regras da Saúde.
              </span>
            </span>
          </label>
          <label className="regras-numero">
            Concluída e o cliente continua crítico: abre de novo depois de
            <input
              className="campo"
              type="number"
              required
              min={0}
              max={60}
              value={r.criticos.voltar_dias}
              onChange={(e) => criticos({ voltar_dias: e.target.valueAsNumber })}
            />
            dias
          </label>
          <p className="exemplo-regra">
            {r.criticos.voltar_dias === 0
              ? 'Zero: não abre de novo enquanto o cliente não sair do caso crítico e voltar.'
              : 'Descartada, só abre de novo se o cliente sair do caso crítico e voltar.'}
          </p>
        </section>

        <section className="cartao regras-secao" hidden={topico !== 'massa'}>
          <div>
            <h2>Problema em massa</h2>
            <p className="suave">Demandas do mesmo assunto no mesmo dia.</p>
          </div>
          <label className="regras-numero">
            Vira problema em massa com mais de
            <input
              className="campo"
              type="number"
              required
              min={2}
              max={500}
              value={r.massa.demandas}
              onChange={(e) => massa({ demandas: e.target.valueAsNumber })}
            />
            demandas
          </label>
          <label className="regras-numero">
            Avisa que é possível a partir de
            <input
              className="campo"
              type="number"
              required
              min={2}
              max={100}
              value={r.massa.empresas}
              onChange={(e) => massa({ empresas: e.target.valueAsNumber })}
            />
            empresas diferentes
          </label>
          {!NUMERO_RUIM(r.massa.demandas, 2, 500) && !NUMERO_RUIM(r.massa.empresas, 2, 100) && (
            <p className="exemplo-regra">
              <strong>Exemplo:</strong> {r.massa.empresas} clientes reclamando de repasse no mesmo dia geram o
              aviso "possível". Com {r.massa.demandas + 1} demandas, vira problema em massa.
            </p>
          )}
        </section>

        <section className="cartao regras-secao" hidden={topico !== 'links'}>
          <div>
            <h2>Link das conversas</h2>
            <p className="suave">
              Tem que ser o mesmo endereço em que o time entra no Chatwoot. Com outro, ele pede login de novo.
            </p>
          </div>
          <label className="rotulo-campo">
            Endereço do Chatwoot
            <input
              className="campo"
              placeholder="https://chatwoot.movingpay.corp"
              maxLength={1000}
              value={r.links.chatwoot}
              onChange={(e) => links({ chatwoot: e.target.value })}
            />
          </label>
        </section>
      </fieldset>

      {admin && ((topico && topico !== 'equipe') || mudou) && (
        <div className={`regras-salvar ${mudou ? 'mudou' : ''}`}>
          <span className={problema || salvar.error ? 'erro' : 'suave'} role="status">
            {problema ??
              (salvar.error
                ? mensagemErro(salvar.error)
                : mudou
                  ? 'Você tem mudanças não salvas.'
                  : d.atualizado_em
                    ? `Salvo por ${d.atualizado_por} há ${idade(d.atualizado_em)}.`
                    : 'Usando as regras padrão.')}
          </span>
          {mudou && (
            <button type="button" className="botao" onClick={() => setR(d.regras)}>
              Desfazer
            </button>
          )}
          <button
            type="submit"
            className="botao primario"
            disabled={!mudou || !!problema || salvar.isPending}
          >
            {salvar.isPending ? 'Salvando…' : 'Salvar regras'}
          </button>
        </div>
      )}
    </form>
  );
}
