export class Html {
  constructor(readonly text: string) {}
}
type Part = string | number | Html | Html[];

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function render(part: Part): string {
  if (part instanceof Html) return part.text;
  if (Array.isArray(part)) return part.map(render).join("");
  return String(part).replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Markup with every value escaped, unless the value is itself made by html``. Quote every attribute. */
export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.reduce((out, s, i) => out + render(parts[i - 1]!) + s));
}

export function page(body: Html, status = 200): Response {
  const doc = html`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hobbes</title>
<meta name="description" content="Hobbes finds what’s wrong with your website. Your first scan is free.">
<link rel="stylesheet" href="/style.css">
<body>${body}</body>
</html>`;
  return new Response(doc.text, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

export function errorText(error?: string): Html | "" {
  return error ? html`<p role="alert">${error}</p>` : "";
}

/** One field of a posted form, or "" if it's missing. */
export async function formField(request: Request, name: string): Promise<string> {
  return String((await request.formData()).get(name) ?? "");
}

export function redirect(location: string, ...cookies: string[]): Response {
  const headers = new Headers({ Location: location });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
