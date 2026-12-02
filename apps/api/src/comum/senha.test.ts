import { describe, expect, it } from 'vitest';
import { conferirSenha, hashSenha, senhaProvisoria } from './senha';
import { ESCOPOS_DO_PAPEL, cookieSessao, lerCookie } from './sessao';

describe('senha', () => {
  it('confere a certa e recusa a errada; o hash não contém a senha', async () => {
    const h = await hashSenha('Moving@2026');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(h).not.toContain('Moving@2026');
    expect(await conferirSenha('Moving@2026', h)).toBe(true);
    expect(await conferirSenha('moving@2026', h)).toBe(false);
    expect(await conferirSenha('x', 'lixo')).toBe(false);
  });
  it('mesma senha, hashes diferentes (sal)', async () => {
    expect(await hashSenha('abcdefgh')).not.toBe(await hashSenha('abcdefgh'));
  });
  it('senha provisória com 12 caracteres sem ambíguos', () => {
    const s = senhaProvisoria();
    expect(s).toHaveLength(12);
    expect(s).not.toMatch(/[0O1lI]/);
  });
});

describe('sessão', () => {
  it('lê o cookie entre outros', () => {
    expect(lerCookie('a=1; saude_sessao=abc%2B; b=2', 'saude_sessao')).toBe('abc+');
    expect(lerCookie(undefined, 'saude_sessao')).toBeNull();
  });
  it('cookie httpOnly; Secure só quando pedido', () => {
    expect(cookieSessao('t', 60, false)).toBe('saude_sessao=t; Path=/; HttpOnly; SameSite=Lax; Max-Age=60');
    expect(cookieSessao('t', 60, true)).toContain('; Secure');
  });
  it('usuário só lê; admin escreve e gerencia contas', () => {
    expect(ESCOPOS_DO_PAPEL.usuario).not.toContain('painel:write');
    expect(ESCOPOS_DO_PAPEL.admin).toEqual(expect.arrayContaining(['painel:write', 'contas:admin']));
  });
});
