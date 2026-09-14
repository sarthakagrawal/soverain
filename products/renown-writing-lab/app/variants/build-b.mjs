export function mount(root, context) {
  const { experience, variant, ui } = context;
  if (!ui || !root) return () => {};

  const layout = document.createElement('div');
  layout.className = `midian-${experience}-${variant}`;

  const editor = ui.editor();
  const suggestions = ui.suggestions();
  const research = ui.research();
  const models = ui.models();
  const outline = ui.outline();
  const provenance = ui.provenance();

  if (experience === 'writing') {
    layout.appendChild(editor);
    if (variant === 'A') {
      layout.style.display = 'grid';
      layout.style.gridTemplateColumns = '1fr 260px';
      const side = document.createElement('aside');
      side.appendChild(suggestions);
      layout.appendChild(side);
    } else {
      const inbox = document.createElement('div');
      inbox.id = 'review-inbox';
      inbox.style.display = 'none';
      inbox.appendChild(suggestions);

      const reviewBtn = document.createElement('button');
      reviewBtn.textContent = 'Review Inbox';
      let visible = false;
      const toggle = () => { visible = !visible; inbox.style.display = visible ? 'block' : 'none'; };
      reviewBtn.onclick = toggle;
      

      layout.appendChild(inbox);
      layout.appendChild(reviewBtn);
    }
  } else {
    const reader = ui.reader();
    layout.appendChild(reader);

    if (variant === 'B') {
      const nav = document.createElement('nav');
      nav.appendChild(ui.exploration());
      layout.appendChild(nav);
    }

    const lenses = ui.lenses();
    layout.appendChild(lenses);

    const annotations = ui.annotations();
    layout.appendChild(annotations);
  }

  layout.appendChild(research);
  layout.appendChild(models);
  layout.appendChild(outline);
  layout.appendChild(provenance);

  root.appendChild(layout);

  return () => {
    if (layout.parentNode) layout.remove();
  };
}
