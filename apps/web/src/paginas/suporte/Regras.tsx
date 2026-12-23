import { INTERVALOS_ROTINA, type RegrasSuporte } from '@saude/contracts';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { useAdmin } from '../../api/conta';
import {
  type TelaRegras,
  idade,
  useDescartarCandidato,
  useIncluirNaEquipe,
  useRegras,
  useRodarAgora,
  useSalvarRegras,
  useTirarDaEquipe,
} from '../../api/suporte';
import { Carregando, Falha } from '../../componentes/Estado';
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
        <h1>Regras</h1>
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
        <>
          <Rodada d={q.data} />
          <Equipe d={q.data} admin={admin} />
          <Formulario d={q.data} admin={admin} />
        </>
      )}
    </>
  );
}

function Rodada({ d }: { d: TelaRegras }) {
  const rodar = useRodarAgora();
  return (
    <section className="cartao linha entre" style={{ gap: 12 }}>
      <div>
        <strong>
          {d.ultima_rodada ? `Última rodada há ${idade(d.ultima_rodada)}` : 'A rotina ainda não rodou'}
        </strong>
        <p className="suave" style={{ margin: '2px 0 0', fontSize: 13 }} role="status">
          {d.rodada_pedida
            ? 'Rodada pedida: começa em até 5 minutos.'
            : '"Rodar agora" vale mesmo com a rotina pausada ou fora do horário.'}
        </p>
        {rodar.error && <p className="erro">{mensagemErro(rodar.error)}</p>}
      </div>
      <button
        type="button"
        className="botao"
        disabled={d.rodada_pedida || rodar.isPending}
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

function Formulario({ d, admin }: { d: TelaRegras; admin: boolean }) {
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
  const links = (x: Partial<RegrasSuporte['links']>) => setR((a) => ({ ...a, links: { ...a.links, ...x } }));
  const horarioRuim = r.rotina.inicio_h >= r.rotina.fim_h;
  const problema = horarioRuim
    ? 'O início tem que ser antes do fim.'
    : !r.rotina.dias.length
      ? 'Escolha pelo menos um dia.'
      : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate(r);
      }}
    >
      <fieldset disabled={!admin} className="regras-form">
        <section className="cartao regras-secao">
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

        <section className="cartao regras-secao">
          <h2>Quando a rotina roda</h2>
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
        </section>

        <section className="cartao regras-secao">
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
        </section>

        <section className="cartao regras-secao">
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

      {admin && (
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
