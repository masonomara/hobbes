import { bannedWords } from "./banned-words";

export async function sendEmail(env: Env, to: string, subject: string, text: string): Promise<void> {
  const banned = bannedWords(`${subject}\n${text}`);
  if (banned.length) throw new Error(`Email not sent, banned words: ${banned.join(", ")}`);
  await env.EMAIL.send({ to, from: { email: env.EMAIL_FROM, name: "Hobbes" }, subject, text });
}
