// Historial propio de pantallas: sirve para que «‹» y el botón atrás del teléfono retrocedan
// en vez de abrir otra vez la pantalla anterior como si fuera nueva.
export function createNavStack() {
  const stack = [];
  return {
    visit(hash) {
      if (stack.length > 1 && stack[stack.length - 2] === hash) { stack.pop(); return 'back'; }
      if (stack[stack.length - 1] !== hash) stack.push(hash);
      return 'forward';
    },
    replaceTop(hash) { if (stack.length) stack[stack.length - 1] = hash; else stack.push(hash); },
    previous() { return stack[stack.length - 2]; },
    canGoBack() { return stack.length > 1; },
    get stack() { return [...stack]; },
  };
}
