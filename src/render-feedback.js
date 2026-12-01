export function createRenderFeedback(element, delay = 150) {
  let current, timer;
  function clear() {
    clearTimeout(timer);
    current = undefined;
    element.hidden = true;
    element.textContent = "";
  }
  return {
    start(message) {
      clear();
      const ticket = Symbol();
      current = ticket;
      timer = setTimeout(() => {
        if (current !== ticket) return;
        element.hidden = false;
        element.textContent = message;
      }, delay);
      return ticket;
    },
    finish(ticket) {
      if (current === ticket) clear();
    },
    clear,
  };
}
