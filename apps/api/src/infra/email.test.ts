import { describe, expect, it } from 'vitest';
import { modeloEmail } from './email.service';

const base = {
  previa: 'p',
  etiqueta: 'Convite',
  titulo: 'Rodrigo, seu acesso ao painel está pronto',
  paragrafos: ['Texto padrão.'],
  botao: 'Criar minha senha',
  link: 'https://painel/definir-senha?token=x',
  validade: 'O link vale 7 dias e funciona uma única vez.',
  aviso: 'Não esperava?',
  painel: 'https://painel',
};

describe('e-mail do convite', () => {
  it('a mensagem de quem convida vem antes do texto padrão, com quebras de linha e sem HTML', () => {
    const mensagem = { texto: 'Bom dia Rodrigo\n\n<b>Segue</b> acesso', autor: 'Leo', email: 'leo@x.com' };
    const { html, texto } = modeloEmail({ ...base, mensagem });
    expect(html).toContain('Bom dia Rodrigo<br><br>&lt;b&gt;Segue&lt;/b&gt; acesso');
    expect(html.indexOf('Bom dia Rodrigo')).toBeLessThan(html.indexOf('<h1'));
    expect(html).toContain('Texto padrão.');
    expect(html).toContain('escreva para leo@x.com');
    expect(texto.startsWith('Bom dia Rodrigo')).toBe(true);
  });

  it('sem mensagem, continua como era', () => {
    const { html } = modeloEmail(base);
    expect(html).not.toContain('Mensagem de');
    expect(html).toContain('Não responda este e-mail.');
  });
});
