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
  async enviar(para: string, assunto: string, html: string, texto: string): Promise<boolean> {
    if (!this.transporte || !this.config.SMTP_FROM) return false;
    try {
      await this.transporte.sendMail({
        from: { name: this.config.SMTP_FROM_NAME, address: this.config.SMTP_FROM },
        to: para,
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

/** E-mail simples, com a cara do painel: título, texto, um botão e o link escrito por extenso. */
export function modeloEmail(o: {
  titulo: string;
  paragrafos: string[];
  botao: string;
  link: string;
  rodape: string;
}) {
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f5f6f8;font-family:Inter,Segoe UI,Arial,sans-serif;color:#101828">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #eaecf0;border-radius:14px">
<tr><td style="padding:28px 32px 8px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:34px;height:34px;border-radius:9px;background:#2563eb;color:#fff;font-weight:700;font-size:14px;text-align:center">SC</td>
<td style="padding-left:10px"><div style="font-weight:700;font-size:15px">Saúde dos Clientes</div><div style="font-size:12px;color:#475467">Suporte · MovingPay</div></td>
</tr></table></td></tr>
<tr><td style="padding:16px 32px 4px"><h1 style="margin:0;font-size:20px">${esc(o.titulo)}</h1></td></tr>
${o.paragrafos.map((p) => `<tr><td style="padding:8px 32px 0;font-size:14px;line-height:1.6;color:#344054">${esc(p)}</td></tr>`).join('')}
<tr><td style="padding:22px 32px 8px"><a href="${esc(o.link)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:8px">${esc(o.botao)}</a></td></tr>
<tr><td style="padding:12px 32px 4px;font-size:12px;color:#475467">Se o botão não abrir, copie este endereço no navegador:<br><span style="word-break:break-all;color:#1d4ed8">${esc(o.link)}</span></td></tr>
<tr><td style="padding:16px 32px 28px;font-size:12px;color:#667085">${esc(o.rodape)}</td></tr>
</table></td></tr></table></body></html>`;
  const texto = [o.titulo, '', ...o.paragrafos, '', `${o.botao}: ${o.link}`, '', o.rodape].join('\n');
  return { html, texto };
}
