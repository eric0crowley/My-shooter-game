// UI only: roll, rewards, timer and modifiers remain owned by the game.
export function renderPerkChoices(root, choices, { owned = {}, format = String, onChoose = () => {}, doc = root.ownerDocument } = {}) {
  let selected = false;
  const choose = (event, i) => {
    event.preventDefault(); event.stopPropagation();
    if (selected) return;
    selected = true; onChoose(i);
  };
  root.replaceChildren(...choices.map((perk, i) => {
    const b = doc.createElement('button');
    b.type = 'button'; b.className = 'perk-card'; b.id = `perk-choice-${i}`;
    const level = (owned[perk.id] || 0) + 1;
    const values = [['i', perk.icon], ['strong', perk.name], ['small', perk.text], ['em', `سطح ${format(level)} از ${format(perk.max)}`], ['kbd', ['Z', 'X', 'C'][i] || '']];
    for (const [tag, text] of values) {
      const node = doc.createElement(tag); node.textContent = text;
      if (tag === 'kbd') node.className = 'desktop-only';
      b.append(node);
    }
    b.setAttribute('aria-label', `${perk.name} · ${perk.text} · ${values[3][1]}`);
    b.addEventListener('pointerdown', event => { if (event.button === 0) choose(event, i); });
    // Enter/Space and assistive activation produce a semantic click with detail=0.
    // A pointer click (detail>0) must not select twice after pointerdown.
    b.addEventListener('click', event => { if (event.detail === 0) choose(event, i); });
    return b;
  }));
}
