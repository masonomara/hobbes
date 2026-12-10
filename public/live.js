// Keeps every [data-live] element current. Its value is a site ID, and that site's agent sends a
// message on each change. The page itself is fetched again, so the server stays the only renderer.
// The script tag names the page to fetch, because a form's error shows at the form's own address.
const { page } = document.currentScript.dataset;
let busy = false;
let again = false;

async function refresh() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    const res = await fetch(page);
    if (!res.ok || res.redirected) return location.assign(page);
    const next = new DOMParser().parseFromString(await res.text(), "text/html");
    for (const el of document.querySelectorAll("[data-live]")) {
      const fresh = next.getElementById(el.id);
      if (!fresh) continue;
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

function listen(siteId) {
  const socket = new WebSocket(`/agents/site-agent/${siteId}`);
  socket.onmessage = (event) => {
    if (JSON.parse(event.data).type === "cf_agent_state") refresh();
  };
  socket.onclose = (event) => {
    // Signed out, or the site was removed. Anything else is a dropped connection.
    if (event.code === 4001 || event.code === 4004) location.assign(page);
    else setTimeout(listen, 3000, siteId);
  };
}

for (const id of new Set([...document.querySelectorAll("[data-live]")].map((el) => el.dataset.live))) listen(id);
// A place in line changes when other sites' scans start, which this site's agent doesn't hear about.
setInterval(() => document.querySelector("[data-queued]") && refresh(), 10_000);
