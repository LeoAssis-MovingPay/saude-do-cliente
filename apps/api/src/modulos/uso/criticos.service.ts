import { Inject, Injectable } from '@nestjs/common';
import { NovaDemanda } from '@saude/contracts';
import { type Banco, logs, regrasSuporte, suporte, uso } from '@saude/db';
import { BANCO } from '../../infra/infra.module';
import { SuporteService } from '../suporte/suporte.service';
import { UsoService } from './uso.service';

const DIA = 86_400_000;

/**
 * Já conhecido: não abre outra enquanto a demanda está aberta ou foi descartada. Concluída e o cliente segue
 * crítico, volta depois do prazo de Regras do Suporte. Demanda apagada conta como nunca aberta.
 */
export function deveAbrir(
  conhecido: { status: string | null; fechada_em: Date | null } | undefined,
  voltarDias: number,
  agora: Date,
): boolean {
  if (!conhecido || conhecido.status === null) return true;
  if (conhecido.status !== 'concluida' || !voltarDias || !conhecido.fechada_em) return false;
  return agora.getTime() - conhecido.fechada_em.getTime() >= voltarDias * DIA;
}

/** Cliente em caso crítico na registradora vira demanda pendente (Triagem), já preenchida, sem repetir. */
@Injectable()
export class CriticosService {
  constructor(
    @Inject(BANCO) private readonly db: Banco,
    private readonly usoService: UsoService,
    private readonly suporteService: SuporteService,
  ) {}

  /** Chamado depois de cada leitura da registradora, só com as empresas que vieram nela. */
  async registradora(empresaIds: string[]) {
    const { criticos: regra } = await regrasSuporte.regras(this.db);
    if (!regra.registradora || !empresaIds.length) return 0;
    const lidas = new Set(empresaIds);
    const { empresas } = await this.usoService.registradoraDaCarteira();
    const agora = empresas.filter((e) => lidas.has(e.id));
    await uso.tirarCriticos(
      this.db,
      agora.filter((e) => e.situacao === 'em_dia' || e.situacao === 'atencao').map((e) => e.id),
    );
    const criticas = agora.filter((e) => e.situacao === 'critico');
    const conhecidos = await uso.criticosConhecidos(
      this.db,
      criticas.map((e) => e.id),
    );
    let abertas = 0;
    for (const empresa of criticas) {
      if (!deveAbrir(conhecidos.get(empresa.id), regra.voltar_dias, new Date())) continue;
      const [aberta] = await suporte.demandasDaRegistradora(this.db, empresa.id);
      if (aberta) {
        await uso.gravarCritico(this.db, empresa.id, aberta.id);
        continue;
      }
      try {
        const pagina = await this.usoService.paginaDeUrs(empresa.id);
        if (!pagina || !('nova_demanda' in pagina)) continue;
        const nova = await this.suporteService.criarDemanda(
          NovaDemanda.parse({ ...pagina.nova_demanda, origem: 'manual', empresa_id: empresa.id }),
          { nome: 'painel', escopos: [] },
        );
        await uso.gravarCritico(this.db, empresa.id, nova.id ?? null);
        abertas++;
      } catch (e) {
        // uma empresa com problema não pode perder a leitura das outras; tenta de novo na próxima
        await logs
          .gravar(this.db, [
            {
              nivel: 'erro',
              origem: 'suporte.criticos',
              mensagem: `Não foi possível abrir a demanda do caso crítico (${(e as Error).message.slice(0, 200)}).`,
              detalhes: { empresa_id: empresa.id },
              enviado_por: 'painel',
            },
          ])
          .catch(() => undefined);
      }
    }
    if (abertas)
      await logs
        .gravar(this.db, [
          {
            nivel: 'aviso',
            origem: 'suporte.criticos',
            mensagem: `${abertas} ${abertas === 1 ? 'caso crítico da registradora virou demanda' : 'casos críticos da registradora viraram demandas'} na Triagem.`,
            enviado_por: 'painel',
          },
        ])
        .catch(() => undefined);
    return abertas;
  }
}
