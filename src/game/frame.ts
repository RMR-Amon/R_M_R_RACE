/**
 * Goes on when the next picture is on its way to the screen. A page in the background gets no pictures:
 * there a message to itself is the quickest way to go on.
 */
export function nextFrame(): Promise<void> {
  return new Promise((on) => {
    const { port1, port2 } = new MessageChannel();
    let waiting = true;
    const go = () => {
      if (!waiting) return;
      waiting = false;
      port1.onmessage = () => {
        port1.close();
        on();
      };
      port2.postMessage(0);
    };
    if (document.hidden) go();
    else {
      requestAnimationFrame(go);
      setTimeout(go, 100);
    }
  });
}
