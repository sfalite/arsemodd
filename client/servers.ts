/**
 * The "Servers" window: every modd.io server running Arsemodd, by region, with the number of
 * players, and buttons to join one, start a new one or refresh the list.
 */
import { pageRooms, switchRoom } from '@moddio/client/browser';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

interface RoomInfo { name: string; label?: string; players: number; maxPlayers: number; versionLabel?: string; full: boolean; spectators?: boolean; region: string | null }

export class ServersPanel {
  private timer = 0;
  private busy = false;
  private joining = false;

  constructor(private onShow: () => void, private onHide: () => void, private toast: (msg: string, err?: boolean) => void) {
    $('btn-servers').addEventListener('click', () => this.toggle());
    $('sv-close').addEventListener('click', () => this.close());
    $('sv-refresh').addEventListener('click', () => void this.refresh());
    $('sv-new').addEventListener('click', () => this.go('new'));
    $('servers').addEventListener('pointerdown', (e) => { if (e.target === $('servers')) this.close(); });
  }

  get isOpen(): boolean { return !$('servers').classList.contains('hidden'); }
  toggle(): void { if (this.isOpen) this.close(); else this.open(); }

  open(): void {
    if (this.isOpen) return;
    $('servers').classList.remove('hidden');
    this.onShow();
    void this.refresh();
    this.timer = window.setInterval(() => void this.refresh(), 6000);
  }

  close(): void {
    if (!this.isOpen) return;
    $('servers').classList.add('hidden');
    clearInterval(this.timer);
    this.onHide();
  }

  private go(target: string, opts?: Record<string, unknown>): void {
    if (this.joining) return;
    this.joining = true;
    setTimeout(() => { this.joining = false; }, 2200); // the platform allows one switch every 2 s
    this.toast(target === 'new' ? 'Starting a new server…' : 'Joining…');
    try {
      switchRoom(target, { ...opts, onFailed: (why: string) => { this.toast(String(why || 'Could not join that server'), true); this.joining = false; } } as never);
    } catch (e) {
      this.toast(String((e as Error)?.message ?? e), true);
      this.joining = false;
    }
  }

  async refresh(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const list = $('sv-list');
    try {
      const data = await pageRooms();
      const rooms = data.rooms as RoomInfo[];
      const regions = (data.regions ?? []) as { id: string; name: string }[];
      const current = data.current as string | null;
      const mine = rooms.find((r) => r.name === current);
      list.replaceChildren();
      const row = (title: string, r: RoomInfo | null, region?: string) => {
        const row = el('div', 'sv-row');
        const nm = el('div', 'nm', title);
        if (r?.versionLabel && mine?.versionLabel && r.versionLabel !== mine.versionLabel) nm.appendChild(el('small', '', r.versionLabel));
        const pl = el('div', `pl num${r?.full ? ' full' : ''}`, r ? `${r.players}/${r.maxPlayers}` : '0 players');
        const btn = el('button', `btn small${r && r.name === current ? ' ghost' : ''}`) as HTMLButtonElement;
        btn.type = 'button';
        if (r && r.name === current) { btn.textContent = 'Here'; btn.disabled = true; }
        else if (r?.full) { btn.textContent = 'Full'; btn.disabled = true; }
        else if (!r) { btn.textContent = 'Start'; btn.addEventListener('click', () => this.go('region', { region })); }
        else { btn.textContent = 'Join'; btn.addEventListener('click', () => this.go(r.name)); }
        row.append(nm, pl, btn);
        list.appendChild(row);
      };
      if (!regions.length) {
        // Local testing (`moddio dev`) or a game whose servers don't run by region: one flat list.
        if (!rooms.length) list.appendChild(el('div', 'sv-note', 'No servers are running right now.'));
        rooms.forEach((r, i) => row(`Server ${i + 1}`, r));
        list.appendChild(el('div', 'sv-note', 'Switching servers is only available in the published game.'));
      } else {
        for (const g of regions) {
          const head = el('div', 'sv-region');
          const left = el('span', '', g.name);
          if (g.id === data.region) left.appendChild(el('span', 'near', 'nearest'));
          head.appendChild(left);
          list.appendChild(head);
          const here = rooms.filter((r) => r.region === g.id);
          here.forEach((r, i) => row(`${g.name} ${i + 1}`, r));
          if (!here.length) row(`${g.name} 1`, null, g.id);
        }
      }
    } catch (e) {
      list.replaceChildren(el('div', 'sv-note', `Could not load the server list${(e as Error)?.message ? ` (${(e as Error).message})` : ''}.`));
    } finally {
      this.busy = false;
    }
  }
}
