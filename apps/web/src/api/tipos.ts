import type { ComponenteScore, Faixa } from '@saude/contracts';

export interface SaudeAtual {
  score: number;
  faixa: Faixa;
  tendencia_7d: number;
  componentes: ComponenteScore[];
  calculado_em: string;
}

export interface EmpresaLista {
  id: string;
  nome: string;
  responsavel: string | null;
  score: number | null;
  faixa: Faixa | null;
  tendencia_7d: number | null;
  usuarios: number;
}

export interface UsuarioLista {
  id: string;
  empresa_id: string;
  email: string | null;
  jira_account_id: string | null;
  chatwoot_contact_id: number | null;
  ativo: boolean;
  interno: boolean;
  nome: string;
  area: string | null;
  telefone: string | null;
  score: number | null;
  faixa: Faixa | null;
  tendencia_7d: number | null;
}

export interface Atrito {
  id: string;
  titulo: string;
  gravidade: 'baixa' | 'media' | 'alta';
  descricao: string | null;
  ocorrido_em: string;
  resolvido_em: string | null;
  origem: 'manual' | 'grok';
  criado_por: string;
}

export interface PontoHistorico {
  dia: string;
  score: number;
}

export interface DetalheEmpresa {
  empresa: {
    id: string;
    nome: string;
    responsavel: string | null;
    cnpj: string | null;
    customer_id: string | null;
    jira_organizacao: string | null;
    ativo: boolean;
  };
  saude: SaudeAtual | null;
  usuarios: UsuarioLista[];
  atritos: Atrito[];
  historico: PontoHistorico[];
}

export interface DetalheUsuario {
  usuario: {
    id: string;
    nome: string;
    area: string | null;
    telefone: string | null;
    email: string | null;
    jira_account_id: string | null;
    chatwoot_contact_id: number | null;
    ativo: boolean;
    interno: boolean;
    empresa_id: string;
    empresa_nome: string;
  };
  saude: SaudeAtual | null;
  historico: PontoHistorico[];
}

export interface SugestaoPendente {
  id: string;
  tipo: 'atrito' | 'vinculo' | 'motivo';
  confianca: number | null;
  payload: Record<string, unknown>;
  criada_em: string;
  empresa_id: string | null;
  empresa_nome: string | null;
}

export interface VisaoGeral {
  faixas: { faixa: Faixa; n: number; media: number }[];
  sugestoes_pendentes: number;
  pendencias_entrada: number;
}

export interface EmpresaCadastro {
  id: string;
  customer_id: string | null;
  nome: string;
  cnpj: string | null;
  responsavel: string | null;
  jira_organizacao: string | null;
  ativo: boolean;
  usuarios: number;
  grupos: number;
}

export interface UsuarioCadastro {
  id: string;
  empresa_id: string;
  empresa_nome: string;
  nome: string;
  area: string | null;
  telefone: string | null;
  email: string | null;
  jira_account_id: string | null;
  chatwoot_contact_id: number | null;
  ativo: boolean;
  interno: boolean;
}

export interface GrupoCadastro {
  jid: string;
  nome: string | null;
  empresa_id: string | null;
  empresa_nome: string | null;
  criado_em: string;
}

export interface UsuarioMonitorado {
  id: string;
  nome: string;
  area: string | null;
  telefone: string | null;
  email: string | null;
  ativo: boolean;
  interno: boolean;
  chatwoot_contact_id: number | null;
  jira_account_id: string | null;
  empresa_id: string;
  empresa_nome: string;
  score: number | null;
  faixa: Faixa | null;
  tendencia_7d: number | null;
  motivo_principal: string | null;
}

export interface PaginaUsuarios {
  itens: UsuarioMonitorado[];
  total: number;
  pagina: number;
  limite: number;
  por_faixa: Record<string, number>;
}

export interface PendenciaCadastro {
  id: string;
  tipo: 'empresa' | 'grupo' | 'usuario';
  ref: string;
  motivo: string;
  origem: string;
  status: 'aberta' | 'resolvida' | 'ignorada';
  detalhe: {
    texto?: string;
    registro?: Record<string, unknown> & {
      nome?: string | null;
      telefone?: string | null;
      email?: string | null;
    };
    sugestao?: { id: string; nome: string } | null;
    empresas_dos_grupos?: { id: string; nome: string }[];
    empresa_atual?: { id: string; nome: string };
    empresa_nova?: { id: string; nome: string };
    usuarios?: { id: string; nome: string; empresa: string }[];
  };
  ocorrencias: number;
  usuario_id: string | null;
  usuario_nome: string | null;
  usuario_empresa_id: string | null;
  usuario_empresa_nome: string | null;
  usuario_telefone: string | null;
  usuario_email: string | null;
  usuario_area: string | null;
  usuario_jira_account_id: string | null;
  usuario_chatwoot_contact_id: number | null;
  usuario_ativo: boolean | null;
  usuario_interno: boolean | null;
  grupo_jid: string | null;
  grupo_nome: string | null;
  resolucao: string | null;
  resolvida_por: string | null;
  resolvida_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

export interface PaginaPendencias {
  itens: PendenciaCadastro[];
  total: number;
  pagina: number;
  limite: number;
  por_motivo: Record<string, number>;
}
