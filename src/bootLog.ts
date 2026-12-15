/**
 * Start-up diagnostics. Each start-up step and any error is shown on screen if loading fails, and,
 * while developing, is also sent to the dev server's terminal, so a problem on a phone can be read on
 * the computer.
 */

const steps: string[] = [];
let box: HTMLElement | null = null;

function relay(kind: string, text: string) {
  import.meta.hot?.send('pdc:log', { kind, text, ua: navigator.userAgent, w: innerWidth, h: innerHeight, dpr: devicePixelRatio });
}

let last = performance.now();

/** What the loading screen says while each step runs (the step named is the one just finished). */
const NEXT_TEXT: Record<string, string> = {
  início: 'Carregando o jogo...',
  fonte: 'Montando a mesa...',
  'cena 3D': 'Separando as cartas...',
};

export function bootStep(name: string) {
  const now = performance.now();
  steps.push(name);
  relay('etapa', `${name} (+${Math.round(now - last)} ms)`);
  last = now;
  const boot = document.getElementById('boot');
  if (!boot) return;
  if (name === 'pronto') {
    boot.classList.add('done');
    setTimeout(() => boot.remove(), 400);
  } else if (NEXT_TEXT[name]) document.getElementById('boot-step')!.textContent = NEXT_TEXT[name];
}

/** Lets the loading screen repaint before a long synchronous step. */
export const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

function show(text: string) {
  if (!box) {
    box = document.createElement('pre');
    box.className = 'boot-error';
    Object.assign(box.style, {
      position: 'fixed', left: '12px', right: '12px', bottom: '12px', zIndex: '9999', margin: '0', padding: '12px 14px',
      background: '#2B1B1B', color: '#FFE3DE', font: '13px/1.4 ui-monospace, monospace', whiteSpace: 'pre-wrap',
      borderRadius: '12px', maxHeight: '45vh', overflow: 'auto',
    });
    document.body.append(box);
  }
  box.textContent = `O jogo encontrou um erro ao carregar.\nEtapas concluídas: ${steps.join(' → ') || 'nenhuma'}\n\n${text}`;
}

export function bootError(error: unknown) {
  const text = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  relay('erro', text);
  show(text);
}

window.addEventListener('error', (e) => bootError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => bootError(e.reason));
