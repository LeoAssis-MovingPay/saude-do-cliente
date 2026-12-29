import type { RegrasUso } from '@saude/contracts';
import {
  type ConfigScore,
  PRIORIDADE_PADRAO,
  avaliarRegistradora,
  calcularPrioridade,
  nivelDeUso,
} from '@saude/score-engine';
import { type ReactNode, useId, useState } from 'react';
import { SeloRegistradora } from '../SecaoRegistradora';
import { CORES_PRIORIDADE } from '../tpv';

type Limites = (typeof PRIORIDADE_PADRAO)['limites'];

function Regua({
  rotulo,
  valor,
  max = 100,
  sufixo = '',
  aoMudar,
}: { rotulo: string; valor: number; max?: number; sufixo?: string; aoMudar: (v: number) => void }) {
  const id = useId();
  return (
    <div className="regua">
      <label htmlFor={id}>{rotulo}</label>
      <output htmlFor={id}>
        {valor}
        {sufixo}
      </output>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        value={valor}
        onChange={(e) => aoMudar(e.target.valueAsNumber)}
      />
    </div>
  );
}

function Simulador({ titulo, nota, children }: { titulo: string; nota: string; children: ReactNode }) {
  return (
    <section className="simulador">
      <div>
        <h3>{titulo}</h3>
        <p className="suave">{nota}</p>
      </div>
      {children}
    </section>
  );
}

/** Mexe na saúde e no uso e vê a prioridade sair, com as regras recebidas (salvas ou do rascunho). */
export function SimuladorPrioridade({ uso, limites }: { uso: RegrasUso; limites: Limites }) {
  const [saude, setSaude] = useState(45);
  const [indice, setIndice] = useState(92);
  const nivel = nivelDeUso(indice, uso.niveis);
  const peso = nivel?.peso ?? 1;
  const p = calcularPrioridade(saude, peso, { ...PRIORIDADE_PADRAO, limites });
  const [fundo, cor] = CORES_PRIORIDADE[p.classe];
  return (
    <Simulador titulo="Experimente" nota="Arraste para ver a prioridade mudar. Nada é salvo.">
      <Regua rotulo="Saúde do cliente" valor={saude} aoMudar={setSaude} />
      <Regua rotulo="Índice de uso" valor={indice} aoMudar={setIndice} />
      <p className="resultado" aria-live="polite">
        (100 − {saude}) × {peso.toLocaleString('pt-BR')} <span className="suave">(nível {nivel?.letra})</span>{' '}
        = <strong>{p.valor}</strong>
        <span className="selo-prioridade" style={{ background: fundo, color: cor }}>
          {p.classe}
        </span>
      </p>
    </Simulador>
  );
}

const HOJE = '2026-12-16';
const DIAS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'];

/** A nota da registradora calculada pelo motor de verdade, a partir de um cliente inventado. */
export function SimuladorRegistradora({ config }: { config: ConfigScore }) {
  const [semUr, setSemUr] = useState(4);
  const [paradas, setParadas] = useState(12);
  const [credencial, setCredencial] = useState<'ok' | 'recusada'>('ok');
  // a carência em Regras não pode mudar o exemplo: aqui todos os dias já contam
  const r = avaliarRegistradora(
    {
      credencial,
      dias: DIAS.map((dia) => ({
        dia,
        parcelas: 1000,
        parcelasComUr: 1000 - semUr * 10,
        urs: 1000,
        aceitas: 1000 - paradas * 10,
      })),
    },
    HOJE,
    { ...config.registradora, carenciaDiasUteis: 0 },
    config.faixas,
  );
  return (
    <Simulador titulo="Experimente" nota="Arraste para ver a nota mudar. Nada é salvo.">
      <Regua rotulo="Parcelas sem UR" valor={semUr} sufixo="%" aoMudar={setSemUr} />
      <Regua rotulo="URs paradas" valor={paradas} sufixo="%" aoMudar={setParadas} />
      <label className="linha" style={{ gap: 8 }}>
        <input
          type="checkbox"
          checked={credencial === 'recusada'}
          onChange={(e) => setCredencial(e.target.checked ? 'recusada' : 'ok')}
        />
        Credencial recusada pela registradora
      </label>
      <p className="resultado" aria-live="polite">
        Nota <strong>{r.nota}</strong> <SeloRegistradora s={r.situacao} />
        <span className="suave">
          {r.critico
            ? `Caso crítico: a nota fica em até ${config.registradora.notaMaximaCritico} e a saúde perde ${config.registradora.descontoSaude}.`
            : r.partes
                .filter((x) => x.pontos)
                .map((x) => `−${x.pontos} por ${x.texto}`)
                .join('; ') || 'Nada a descontar.'}
        </span>
      </p>
    </Simulador>
  );
}
