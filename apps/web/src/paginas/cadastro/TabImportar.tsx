import { useState } from 'react';
import { useImportar } from '../../api/consultas';
import { mensagemErro } from './comum';

const MODELOS = {
  empresas: 'id;nome_fantasia;razao_social;situacao\n1;EUROPAG;EUROPAG INTERMEDIACAO DE PAGAMENTOS LTDA;1',
  usuarios: 'nome;email;celular;customers_id;situacao\nMONICA;relacionamento@europag.com.br;11932210854;1;1',
};

export function TabImportar() {
  const [tipo, setTipo] = useState<'empresas' | 'usuarios'>('empresas');
  const [csv, setCsv] = useState('');
  const importar = useImportar();
  const r = importar.data;

  const ler = async (f: File | undefined) => {
    if (!f) return;
    setCsv(await f.text());
    importar.reset();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 20 }}>
      <div className="segmentado" role="group" aria-label="Tipo de planilha">
        {(['empresas', 'usuarios'] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tipo === t}
            onClick={() => {
              setTipo(t);
              importar.reset();
            }}
          >
            {t === 'empresas' ? 'Empresas' : 'Usuários'}
          </button>
        ))}
      </div>
      <p className="suave" style={{ margin: 0 }}>
        {tipo === 'empresas'
          ? 'Importe as empresas primeiro. A chave é o customers_id: importar de novo atualiza, não duplica.'
          : 'Cada usuário é ligado à empresa pelo customers_id. Telefone repetido em outra empresa entra sem telefone e aparece nos avisos.'}{' '}
        Separador ; ou , · Modelo: <code style={{ whiteSpace: 'pre' }}>{MODELOS[tipo].split('\n')[0]}</code>
      </p>
      <label className="linha">
        <input type="file" accept=".csv,text/csv" onChange={(e) => void ler(e.target.files?.[0])} />
      </label>
      <div className="linha">
        <button
          type="button"
          className="botao"
          disabled={!csv || importar.isPending}
          onClick={() => importar.mutate({ tipo, csv, simular: true })}
        >
          Simular
        </button>
        <button
          type="button"
          className="botao primario"
          disabled={!csv || importar.isPending || !r?.simulado}
          onClick={() => importar.mutate({ tipo, csv, simular: false })}
        >
          Gravar
        </button>
        {importar.isPending && <span className="suave">Processando…</span>}
      </div>
      {importar.error && <p className="erro">{mensagemErro(importar.error)}</p>}

      {r && (
        <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2>{r.simulado ? 'Simulação: nada foi gravado ainda' : 'Importação gravada'}</h2>
          <div className="grade" style={{ ['--min' as string]: '140px' }}>
            <div className="kpi">
              <span className="rotulo">Novos</span>
              <span className="valor">{r.criados}</span>
            </div>
            <div className="kpi">
              <span className="rotulo">Atualizados</span>
              <span className="valor">{r.atualizados}</span>
            </div>
            <div className="kpi">
              <span className="rotulo">Repetidos ignorados</span>
              <span className="valor">{r.ignorados}</span>
            </div>
            {r.empresas_criadas > 0 && (
              <div className="kpi">
                <span className="rotulo">Empresas novas</span>
                <span className="valor">{r.empresas_criadas}</span>
              </div>
            )}
            <div className="kpi">
              <span className="rotulo">Erros</span>
              <span className="valor" style={{ color: r.total_erros ? 'var(--risco)' : undefined }}>
                {r.total_erros}
              </span>
            </div>
            <div className="kpi">
              <span className="rotulo">Avisos</span>
              <span className="valor" style={{ color: r.total_avisos ? 'var(--amarelo-texto)' : undefined }}>
                {r.total_avisos}
              </span>
            </div>
          </div>
          {r.simulado && (
            <p className="suave" style={{ margin: 0 }}>
              Confira e clique em Gravar.
            </p>
          )}
          {r.erros.length > 0 && (
            <details open>
              <summary>
                <strong>Erros (linhas que não entram)</strong>
              </summary>
              <ul style={{ fontSize: 13 }}>
                {r.erros.map((e) => (
                  <li key={`e${e.linha}`}>
                    Linha {e.linha}: {e.erro}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {r.avisos.length > 0 && (
            <details>
              <summary>
                <strong>Avisos (entram com ajuste)</strong>
              </summary>
              <ul style={{ fontSize: 13 }}>
                {r.avisos.map((a) => (
                  <li key={`a${a.linha}${a.aviso}`}>
                    Linha {a.linha}: {a.aviso}
                  </li>
                ))}
              </ul>
              {r.total_avisos > r.avisos.length && (
                <p className="suave">… e mais {r.total_avisos - r.avisos.length}.</p>
              )}
            </details>
          )}
        </section>
      )}
    </div>
  );
}
