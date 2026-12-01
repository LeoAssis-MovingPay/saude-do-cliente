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
