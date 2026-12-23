import { createDatabase, generateToken, hashToken, schema, type AccountMailJob } from '@aforo/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type pg from 'pg';

export interface Message {
  to: string;
  subject: string;
  text: string;
}
export type SendMail = (message: Message) => Promise<unknown>;

const HOUR = 3_600_000;

/**
 * El nombre del usuario no aparece en el texto: cualquiera puede registrar una dirección
 * ajena y usaría el nombre para colar su propio mensaje.
 */
export function createAccountMailer(pool: pg.Pool, publicOrigin: string, send: SendMail) {
  const db = createDatabase(pool);
  const { passwordTokens, users } = schema;

  const issueLink = async (userId: string, hours: number): Promise<string> => {
    const token = generateToken();
    await db.insert(passwordTokens).values({
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + hours * HOUR),
    });
    // En el fragmento: ni el servidor, ni el proxy, ni la cabecera Referer lo ven.
    return `${publicOrigin}/cuenta/contrasena#token=${token}`;
  };

  return async ({ email, reason }: AccountMailJob): Promise<void> => {
    const [user] = await db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(sql`lower(${users.email})`, email), isNull(users.deletedAt)));
    // Nadie con esa dirección. No se avisa: sería enviar correo a desconocidos.
    if (!user) return;

    if (user.passwordHash === null) {
      const link = await issueLink(user.id, 24);
      await send({
        to: user.email,
        subject: 'Activa tu cuenta de Aforo',
        text: `Elige una contraseña para activar tu cuenta:\n\n${link}\n\nEl enlace caduca en 24 horas y solo se puede usar una vez. Si no has creado esta cuenta, ignora este mensaje.\n`,
      });
    } else if (reason === 'register') {
      await send({
        to: user.email,
        subject: 'Ya tienes una cuenta en Aforo',
        text: `Alguien ha intentado registrarse con tu correo, pero ya tienes una cuenta. Puedes iniciar sesión aquí:\n\n${publicOrigin}/entrar\n\nSi no has sido tú, no tienes que hacer nada.\n`,
      });
    } else {
      const link = await issueLink(user.id, 1);
      await send({
        to: user.email,
        subject: 'Cambia tu contraseña de Aforo',
        text: `Elige una contraseña nueva:\n\n${link}\n\nEl enlace caduca en 1 hora y solo se puede usar una vez. Si no lo has pedido, ignora este mensaje: tu contraseña no cambia.\n`,
      });
    }
  };
}
