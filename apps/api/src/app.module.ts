import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GuardaTokens } from './comum/auth';
import { EfeitosService } from './infra/efeitos.service';
import { EmailService } from './infra/email.service';
import { InfraModule } from './infra/infra.module';
import { AcoesController } from './modulos/acoes/acoes.controller';
import { CadastroController } from './modulos/cadastro/cadastro.controller';
import { CadastroService } from './modulos/cadastro/cadastro.service';
import { EntradaService } from './modulos/cadastro/entrada.service';
import { AuthController, ContasController } from './modulos/contas/contas.controller';
import { ContasService } from './modulos/contas/contas.service';
import { IngestaoController } from './modulos/ingestao/ingestao.controller';
import { IngestaoService } from './modulos/ingestao/ingestao.service';
import { LancamentosController } from './modulos/lancamentos/lancamentos.controller';
import { LancamentosService } from './modulos/lancamentos/lancamentos.service';
import { LogsController } from './modulos/logs/logs.controller';
import { MotivosController } from './modulos/painel/motivos.controller';
import { PainelController } from './modulos/painel/painel.controller';
import { SaudeController } from './modulos/saude/saude.controller';
import { SaudeService } from './modulos/saude/saude.service';
import { SistemaController } from './modulos/sistema/sistema.controller';
import { SugestoesController } from './modulos/sugestoes/sugestoes.controller';
import { SugestoesService } from './modulos/sugestoes/sugestoes.service';
import { SuporteController } from './modulos/suporte/suporte.controller';
import { SuporteService } from './modulos/suporte/suporte.service';
import { SyncController } from './modulos/sync/sync.controller';
import { TpvController } from './modulos/tpv/tpv.controller';
import { TpvService } from './modulos/tpv/tpv.service';
import { CriticosService } from './modulos/uso/criticos.service';
import { RegrasService } from './modulos/uso/regras.service';
import { RotinasService } from './modulos/uso/rotinas.service';
import { UsoController } from './modulos/uso/uso.controller';
import { UsoService } from './modulos/uso/uso.service';

/**
 * Para adicionar um módulo: crie a pasta em `modulos/`, com controller + service,
 * e registre aqui. Regra: controller valida e delega; regra de negócio fica no service
 * ou no @saude/score-engine; SQL fica no @saude/db.
 */
@Module({
  imports: [InfraModule],
  controllers: [
    SistemaController,
    IngestaoController,
    SaudeController,
    SugestoesController,
    AcoesController,
    PainelController,
    MotivosController,
    CadastroController,
    SyncController,
    LancamentosController,
    TpvController,
    UsoController,
    AuthController,
    ContasController,
    LogsController,
    SuporteController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: GuardaTokens },
    IngestaoService,
    EfeitosService,
    SaudeService,
    SugestoesService,
    CadastroService,
    EntradaService,
    LancamentosService,
    TpvService,
    RotinasService,
    UsoService,
    CriticosService,
    RegrasService,
    ContasService,
    EmailService,
    SuporteService,
  ],
})
export class AppModule {}
