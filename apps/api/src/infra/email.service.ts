import { Inject, Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { CONFIG, type Config } from '../config/config';

/** Envio de e-mail por SMTP (AWS WorkMail). Sem SMTP_HOST configurado, `configurado` é false. */
@Injectable()
export class EmailService {
  private readonly log = new Logger('email');
  private readonly transporte: Transporter | null;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    this.transporte = config.SMTP_HOST
      ? nodemailer.createTransport({
          host: config.SMTP_HOST,
          port: config.SMTP_PORT,
          secure: config.SMTP_SECURITY === 'force_tls',
          requireTLS: config.SMTP_SECURITY === 'starttls',
          ignoreTLS: config.SMTP_SECURITY === 'off',
          auth: config.SMTP_USERNAME
            ? {
                user: config.SMTP_USERNAME,
                pass: config.SMTP_PASSWORD,
                method: config.SMTP_AUTH_MECHANISM.toUpperCase(),
              }
            : undefined,
          connectionTimeout: 15_000,
        })
      : null;
  }

  get configurado() {
    return !!this.transporte && !!this.config.SMTP_FROM;
  }

  /** true se o servidor aceitou a mensagem. Erro vai para o log (sem a senha) e devolve false. */
  async enviar(
    para: string,
    assunto: string,
    html: string,
    texto: string,
    responderPara?: string,
  ): Promise<boolean> {
    if (!this.transporte || !this.config.SMTP_FROM) return false;
    try {
      await this.transporte.sendMail({
        from: { name: this.config.SMTP_FROM_NAME, address: this.config.SMTP_FROM },
        to: para,
        ...(responderPara ? { replyTo: responderPara } : {}),
        subject: assunto,
        html,
        text: texto,
      });
      this.log.log(`enviado para ${para}: ${assunto}`);
      return true;
    } catch (e) {
      this.log.error(`falha ao enviar para ${para}: ${(e as Error).message}`);
      return false;
    }
  }
}

const esc = (t: string) =>
  t.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );

export interface ModeloEmail {
  /** O que uma pessoa escreveu, mostrado acima de tudo. `email`: para onde vai a resposta. */
  mensagem?: { texto: string; autor: string; email?: string };
  /** linha cinza que o leitor de e-mail mostra ao lado do assunto */
  previa: string;
  /** etiqueta acima do título, ex.: "Convite" */
  etiqueta: string;
  titulo: string;
  paragrafos: string[];
  /** passos numerados (opcional) */
  passos?: { titulo: string; texto: string }[];
  botao: string;
  link: string;
  /** frase curta ao lado do botão, ex.: "O link vale 7 dias e funciona uma vez." */
  validade: string;
  /** quadro de informações (opcional), ex.: [["E-mail de acesso", "ana@..."], ["Perfil", "Admin"]] */
  dados?: [string, string][];
  aviso: string;
  /** endereço do painel, mostrado no rodapé */
  painel: string;
}

const AZUL = '#1d4ed8';
const AZUL_ESCURO = '#172554';
const FONTE = "'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif";

/**
 * E-mail em largura total (sem caixa no meio): faixa azul com a marca, título grande, texto, passos,
 * botão, quadro de dados e rodapé. Só tabelas e estilo inline, para abrir igual no Outlook, WorkMail e Gmail.
 */
export function modeloEmail(o: ModeloEmail) {
  const lado = 'padding-left:6%;padding-right:6%';
  const linha = (conteudo: string, estilo = '') => `<tr><td style="${lado};${estilo}">${conteudo}</td></tr>`;

  const passos = o.passos?.length
    ? linha(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${o.passos
          .map(
            (p, i) => `<tr>
<td valign="top" style="width:40px;padding:0 0 18px">
<div style="width:30px;height:30px;line-height:30px;border-radius:15px;background:#dbeafe;color:${AZUL};font-weight:700;font-size:14px;text-align:center">${i + 1}</div></td>
<td valign="top" style="padding:4px 0 18px 6px;font-size:15px;line-height:1.55;color:#344054"><strong style="color:#101828">${esc(p.titulo)}</strong><br>${esc(p.texto)}</td></tr>`,
          )
          .join('')}</table>`,
        'padding-top:22px',
      )
    : '';

  const dados = o.dados?.length
    ? linha(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1px solid #e4e7ec">${o.dados
          .map(
            ([k, v]) => `<tr>
<td style="padding:12px 0;border-bottom:1px solid #e4e7ec;font-size:13px;color:#667085;width:180px">${esc(k)}</td>
<td style="padding:12px 0;border-bottom:1px solid #e4e7ec;font-size:14px;color:#101828;font-weight:600">${esc(v)}</td></tr>`,
          )
          .join('')}</table>`,
        'padding-top:30px',
      )
    : '';

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(o.titulo)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:${FONTE};color:#101828;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(o.previa)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#ffffff">

<tr><td style="background:${AZUL_ESCURO};background-image:linear-gradient(120deg,${AZUL_ESCURO} 0%,${AZUL} 100%);${lado};padding-top:22px;padding-bottom:22px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:40px;height:40px;border-radius:10px;background:#ffffff;color:${AZUL};font-weight:800;font-size:15px;text-align:center;line-height:40px">SC</td>
<td style="padding-left:12px;color:#ffffff"><div style="font-weight:700;font-size:17px;line-height:1.2">Saúde dos Clientes</div>
<div style="font-size:12px;color:#bfdbfe;letter-spacing:.3px">SUPORTE · MOVINGPAY</div></td>
</tr></table></td></tr>

${
  o.mensagem
    ? linha(
        `<div style="font-size:16px;line-height:1.65;color:#101828">${esc(o.mensagem.texto).replace(/\r?\n/g, '<br>')}</div>
<div style="margin-top:14px;font-size:13px;color:#667085">Mensagem de ${esc(o.mensagem.autor)}</div>`,
        'padding-top:32px;padding-bottom:32px',
      )
    : ''
}
<tr><td style="background:#eff4ff;${lado};padding-top:40px;padding-bottom:36px">
<div style="display:inline-block;font-size:12px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:${AZUL};background:#dbeafe;border-radius:999px;padding:5px 12px">${esc(o.etiqueta)}</div>
<h1 style="margin:16px 0 0;font-size:30px;line-height:1.25;font-weight:700;color:#101828">${esc(o.titulo)}</h1>
</td></tr>

${o.paragrafos.map((p, i) => linha(`<p style="margin:0;font-size:16px;line-height:1.65;color:#344054">${esc(p)}</p>`, `padding-top:${i ? 12 : 32}px`)).join('\n')}
${passos}

${linha(
  `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="border-radius:10px;background:${AZUL}"><a href="${esc(o.link)}" target="_blank" style="display:inline-block;padding:15px 28px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${esc(o.botao)} &rarr;</a></td>
</tr></table>
<p style="margin:12px 0 0;font-size:13px;color:#667085">${esc(o.validade)}</p>`,
  'padding-top:26px',
)}
${dados}

${linha(
  `<div style="border-left:4px solid #f59e0b;background:#fffbeb;padding:14px 16px;font-size:14px;line-height:1.55;color:#78350f">${esc(o.aviso)}</div>`,
  'padding-top:30px',
)}

${linha(
  `<p style="margin:0;font-size:13px;line-height:1.6;color:#667085">Se o botão não abrir, copie este endereço no navegador:<br>
<a href="${esc(o.link)}" style="color:${AZUL};word-break:break-all">${esc(o.link)}</a></p>`,
  'padding-top:26px',
)}

<tr><td style="${lado};padding-top:40px"><div style="border-top:1px solid #e4e7ec"></div></td></tr>
${linha(
  `<p style="margin:0;font-size:12px;line-height:1.7;color:#98a2b3">Enviado automaticamente pelo painel <strong style="color:#667085">Saúde dos Clientes</strong> · Suporte MovingPay<br>
<a href="${esc(o.painel)}" style="color:#667085">${esc(o.painel.replace(/^https?:\/\//, ''))}</a> · ${o.mensagem?.email ? `Para responder, escreva para ${esc(o.mensagem.email)}.` : 'Não responda este e-mail.'}</p>`,
  'padding-top:18px;padding-bottom:40px',
)}
</table></body></html>`;

  const texto = [
    ...(o.mensagem ? [o.mensagem.texto, '', `Mensagem de ${o.mensagem.autor}`, '', '---', ''] : []),
    o.titulo,
    '',
    ...o.paragrafos,
    ...(o.passos?.length ? ['', ...o.passos.map((p, i) => `${i + 1}. ${p.titulo}: ${p.texto}`)] : []),
    '',
    `${o.botao}: ${o.link}`,
    o.validade,
    ...(o.dados?.length ? ['', ...o.dados.map(([k, v]) => `${k}: ${v}`)] : []),
    '',
    o.aviso,
    '',
    `Saúde dos Clientes · Suporte MovingPay · ${o.painel}`,
  ].join('\n');
  return { html, texto };
}
