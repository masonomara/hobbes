// Keeps every [data-live] element current. Its value is a site ID, and that site's agent sends a
// message on each change. The page itself is fetched again, so the server stays the only renderer.
// The script tag names the page to fetch, because a form's error shows at the form's own address.
const { page } = document.currentScript.dataset;
let busy = false;
let again = false;
let retry;

// Opening a page cancels a form that is still being sent. Removing a site closes this page's own
// socket before the answer is back, so once a form is sent, only its answer moves the page.
let sending = false;
addEventListener("submit", ({ submitter }) => {
  sending = true;
  // A second click would cancel the first one's request.
  submitter.disabled = true;
  if (submitter.dataset.busy) submitter.textContent = submitter.dataset.busy;
});
function leave() {
  if (!sending) location.assign(page);
}

async function refresh() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    const res = await fetch(page).catch(() => null);
    // Offline, rate limited, or a server error. The page stays as it is, and this change is still owed.
    clearTimeout(retry);
    if (!res?.ok) {
      retry = setTimeout(refresh, 10_000);
      return;
    }
    if (res.redirected) return leave();
    const next = new DOMParser().parseFromString(await res.text(), "text/html");
    for (const el of document.querySelectorAll("[data-live]")) {
      const fresh = next.getElementById(el.id);
      // Signed out, or the site was removed.
      if (!fresh?.dataset.live) return leave();
      if (el.innerHTML !== fresh.innerHTML) el.replaceChildren(...fresh.childNodes);
      el.toggleAttribute("data-queued", fresh.hasAttribute("data-queued"));
    }
  } finally {
    busy = false;
    if (again) {
      again = false;
      refresh();
    }
  }
}

function listen(siteId, delay = 3_000) {
  const socket = new WebSocket(`/agents/site-agent/${siteId}`);
  let opened = false;
  socket.onopen = () => {
    opened = true;
  };
  socket.onmessage = (event) => {
    if (JSON.parse(event.data).type === "cf_agent_state") refresh();
  };
  socket.onclose = async (event) => {
    // Signed out, or the site was removed.
    if (event.code === 4001 || event.code === 4004) return leave();
    if (opened) return setTimeout(listen, 3_000, siteId);
    // Offline, or refused. A page that has lost access is refused for good, and only the page itself says so.
    await refresh();
    setTimeout(listen, delay, siteId, Math.min(delay * 2, 60_000));
  };
}

for (const id of new Set([...document.querySelectorAll("[data-live]")].map((el) => el.dataset.live))) listen(id);
// A place in line changes when other sites' scans start, which this site's agent doesn't hear about.
setInterval(() => document.querySelector("[data-queued]") && refresh(), 10_000);
