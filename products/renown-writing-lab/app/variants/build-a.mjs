export function mount(root, context) {
  const { experience = 'writing', variant = 'A', ui } = context;

  const layout = document.createElement('div');
  layout.className = 'svrn-layout';

  const toolbar = document.createElement('div');
  toolbar.className = 'svrn-toolbar';
  [ui.research(), ui.models(), ui.outline(), ui.provenance()].forEach(w => {
    if (w) toolbar.appendChild(w);
  });

  const readerContainer = document.createElement('div');
  readerContainer.className = 'svrn-reader-area';
  const reader = ui.reader();
  if (reader) readerContainer.appendChild(reader);
  const lenses = ui.lenses();
  if (lenses) readerContainer.appendChild(lenses);
  const annotations = ui.annotations();
  if (annotations) readerContainer.appendChild(annotations);

  const editor = ui.editor();
  const suggestions = ui.suggestions();

  if (experience === 'writing') {
    const desk = document.createElement('div');
    desk.className = 'svrn-desk';

    if (variant === 'A') {
      desk.style.display = 'flex';
      desk.style.flexDirection = 'row';
      desk.style.display = 'grid'; desk.style.gridTemplateColumns = 'minmax(0, 1fr) minmax(250px, 32%)';
      desk.appendChild(editor);
      if (suggestions) {
        
        desk.appendChild(suggestions);
      }
    } else {
      desk.appendChild(editor);

      const inboxContainer = document.createElement('div');
      inboxContainer.className = 'svrn-inbox-container';

      const reviewBtn = document.createElement('button');
      reviewBtn.textContent = 'Review Inbox';

      let visible = false;
      reviewBtn.onclick = () => {
        visible = !visible;
        inboxContainer.style.display = visible ? 'flex' : 'none';
      };

      if (suggestions) {
        inboxContainer.appendChild(suggestions);
      }

      inboxContainer.style.display = 'none';
      inboxContainer.style.flexDirection = 'column';

      desk.appendChild(reviewBtn);
      desk.appendChild(inboxContainer);
    }

    layout.appendChild(desk);
  } else if (experience === 'reading') {
    const readerArea = document.createElement('div');
    readerArea.className = 'svrn-reader-area';

    const r = ui.reader(); if (r) readerArea.appendChild(r);
    const l = ui.lenses(); if (l) readerArea.appendChild(l);
    const a = ui.annotations(); if (a) readerArea.appendChild(a);

    layout.appendChild(readerArea);

    if (variant === 'B') {
      const nav = document.createElement('div');
      nav.className = 'svrn-exploration-nav';
      const exp = ui.exploration();
      if (exp) nav.appendChild(exp);
      layout.appendChild(nav);
    }
  }

  if (toolbar.children.length > 0) {
    layout.appendChild(toolbar);
  }

  root.appendChild(layout);

  return () => {
    if (root.contains(layout)) {
      root.removeChild(layout);
    }
  };
}
