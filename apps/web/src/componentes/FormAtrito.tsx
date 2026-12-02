import { useState } from 'react';
import { useCriarAtrito, useEmpresasCadastro } from '../api/consultas';
import { Campo, mensagemErro } from '../paginas/cadastro/comum';
import { Modal } from './cadastro/Modal';

const TIPOS = [
  { valor: 'operacional', rotulo: 'Operacional (repasse, conciliação, agenda)' },
  { valor: 'atendimento', rotulo: 'Atendimento (demora, retorno, cobrança)' },
  { valor: 'produto', rotulo: 'Produto / bug' },
  { valor: 'comercial', rotulo: 'Comercial (preço, contrato, ameaça de saída)' },
  { valor: 'relacionamento', rotulo: 'Relacionamento (escalou, reclamou com diretoria)' },
];

const GRAVIDADES = [
  { valor: 'baixa', rotulo: 'Baixa', dica: 'tira até 3 pontos, some em 30 dias' },
  { valor: 'media', rotulo: 'Média', dica: 'tira até 6 pontos, some em 60 dias' },
  { valor: 'alta', rotulo: 'Alta', dica: 'tira até 12 pontos, some em 120 dias' },
] as const;

const hoje = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD no fuso local

/** Registrar atrito: algo que desgastou a relação com o cliente e pesa no score. */
export function FormAtrito({ empresaId, aoFechar }: { empresaId?: string; aoFechar: () => void }) {
  const [d, setD] = useState({
    empresa_id: empresaId ?? '',
    tipo: 'operacional',
    gravidade: 'media',
    titulo: '',
    descricao: '',
    referencia: '',
    dia: hoje(),
  });
  const empresas = useEmpresasCadastro('', false);
  const criar = useCriarAtrito();
  const mudar = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const gravidade = GRAVIDADES.find((g) => g.valor === d.gravidade);

  return (
    <Modal titulo="Registrar atrito" aoFechar={aoFechar}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        onSubmit={(ev) => {
          ev.preventDefault();
          // meio-dia no fuso local: a data não "volta um dia" ao virar UTC
          const ocorrido = new Date(`${d.dia}T12:00:00`).toISOString();
          criar.mutate(
            {
              empresa_id: d.empresa_id,
              tipo: d.tipo,
              gravidade: d.gravidade,
              titulo: d.titulo.trim(),
              descricao: d.descricao.trim() || undefined,
              referencia: d.referencia.trim() || undefined,
              ocorrido_em: ocorrido,
            },
            { onSuccess: aoFechar },
          );
        }}
      >
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <label className="rotulo-campo" style={{ flex: '1 1 260px' }}>
            Empresa *
            <select
              className="campo"
              required
              value={d.empresa_id}
              disabled={!!empresaId}
              onChange={(e) => mudar('empresa_id')(e.target.value)}
            >
              <option value="">Selecione</option>
              {empresas.data?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="rotulo-campo" style={{ flex: '1 1 260px' }}>
            Tipo *
            <select className="campo" value={d.tipo} onChange={(e) => mudar('tipo')(e.target.value)}>
              {TIPOS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.rotulo}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset
          style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}
        >
          <legend className="rotulo-campo" style={{ marginBottom: 6 }}>
            Gravidade *
          </legend>
          <div className="segmentado" role="group" aria-label="Gravidade" style={{ alignSelf: 'flex-start' }}>
            {GRAVIDADES.map((g) => (
              <button
                key={g.valor}
                type="button"
                aria-pressed={d.gravidade === g.valor}
                onClick={() => mudar('gravidade')(g.valor)}
              >
                {g.rotulo}
              </button>
            ))}
          </div>
          <span className="suave" style={{ fontSize: 12 }}>
            {gravidade?.dica} (enquanto não for marcado como resolvido)
          </span>
        </fieldset>
        <div className="linha">
          <Campo
            rotulo="O que aconteceu"
            valor={d.titulo}
            aoMudar={mudar('titulo')}
            obrigatorio
            dica="Ex.: Repasse atrasado escalado para a diretoria"
          />
        </div>
        <label className="rotulo-campo">
          Detalhes
          <textarea
            className="campo"
            rows={3}
            style={{ padding: '10px 14px', resize: 'vertical' }}
            value={d.descricao}
            onChange={(e) => mudar('descricao')(e.target.value)}
          />
        </label>
        <div className="linha" style={{ alignItems: 'flex-end' }}>
          <Campo rotulo="Quando" valor={d.dia} aoMudar={mudar('dia')} tipo="date" obrigatorio />
          <Campo
            rotulo="Referência"
            valor={d.referencia}
            aoMudar={mudar('referencia')}
            dica="Ticket, link da conversa…"
          />
        </div>
        {criar.error ? <p className="erro">{mensagemErro(criar.error)}</p> : null}
        <div className="linha">
          <button
            type="submit"
            className="botao primario"
            disabled={criar.isPending || d.titulo.trim().length < 3}
          >
            Registrar
          </button>
          <button type="button" className="botao" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}
