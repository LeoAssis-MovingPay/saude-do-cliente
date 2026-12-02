/** Nome curto dos motivos padrão; a descrição completa fica no title. */
export const MOTIVO_CURTO: Record<string, string> = {
  repasse: 'Repasse / liquidação',
  conciliacao: 'Conciliação',
  agenda_recebiveis: 'Agenda de recebíveis',
  cancelamento_estorno: 'Cancelamento / estorno',
  acesso: 'Acesso / login',
  bug: 'Bug (DSMM)',
  integracao: 'Integração / API',
  cadastro: 'Cadastro',
  duvida_operacional: 'Dúvida operacional',
  atendimento: 'Atendimento',
  outros: 'Outros',
};
export const nomeMotivo = (codigo: string | null, descricao?: string | null) =>
  codigo ? (MOTIVO_CURTO[codigo] ?? descricao ?? codigo) : '—';
