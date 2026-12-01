import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { CadastroService } from '../modulos/cadastro/cadastro.service';

/**
 * Importa uma planilha direto, sem passar pela tela. Sem --gravar, só simula.
 *   node dist/scripts/importar-csv.js empresas /dados/empresas.csv [--gravar]
 *   node dist/scripts/importar-csv.js usuarios /dados/usuarios.csv [--gravar]
 * No Docker (PowerShell, na pasta do projeto, com o CSV nela):
 *   docker compose run --rm -v ${PWD}:/dados api node dist/scripts/importar-csv.js empresas /dados/empresas.csv --gravar
 */
async function main() {
  const [tipo, arquivo] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const gravar = process.argv.includes('--gravar');
  if (!tipo || !arquivo || !['empresas', 'usuarios'].includes(tipo)) {
    console.error('uso: importar-csv.js <empresas|usuarios> <arquivo.csv> [--gravar]');
    process.exit(2);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const servico = app.get(CadastroService);
  const csv = readFileSync(arquivo, 'utf8');
  const r =
    tipo === 'empresas'
      ? await servico.importarEmpresas(csv, !gravar)
      : await servico.importarUsuarios(csv, !gravar);
  console.log(`${gravar ? 'GRAVADO' : 'SIMULAÇÃO (nada gravado; use --gravar)'}`);
  console.log(
    `criados: ${r.criados} · atualizados: ${r.atualizados} · ignorados: ${r.ignorados} · empresas criadas: ${r.empresas_criadas}`,
  );
  console.log(`erros: ${r.total_erros} · avisos: ${r.total_avisos}`);
  for (const e of r.erros.slice(0, 30)) console.log(`  ERRO linha ${e.linha}: ${e.erro}`);
  for (const a of r.avisos.slice(0, 30)) console.log(`  aviso linha ${a.linha}: ${a.aviso}`);
  await app.close();
}

void main();
