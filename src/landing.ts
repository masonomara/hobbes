import { html, page } from "./html";
import { signInForm } from "./sign-in";

const TIGER = String.raw`
    /\_____________/\
   /  \  \ ||| /  /  \
   \__/   \ | /   \__/
   |==   __   __   ==|
   |=   ( o) (o )   =|
   |==     ___     ==|
    \=  -- \ / --  =/
     \  -- _|_ -- /
      \=  '---' =/
       \__|||||_/
`;

export function landing(): Response {
  return page(html`<div class="landing">
<header><strong>Hobbes</strong><button type="button" popovertarget="sign-in">Sign in</button></header>
<main>
<pre aria-hidden="true">${TIGER}</pre>
<h1>Hobbes hunts down what’s wrong with your website.</h1>
<p>Speed, accessibility, best practices, and SEO. Your first scan is free.</p>
<button type="button" class="primary" popovertarget="sign-in">Scan your site</button>
</main>
<dialog popover id="sign-in" aria-label="Sign in">${signInForm()}</dialog>
</div>`);
}
