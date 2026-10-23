const adaptedIdeas = [
  {
    id: 'SQ-001',
    name: 'The Overengineered To-Do App',
    description: 'A productivity app to avoid doing the things on your productivity app.',
    estimatedCost: '$24 / month',
    repositoryLikelihood: 99,
    temperament: 'Thinks it’s a startup',
    color: 'oklch(0.9 0.055 245)',
    illustration: 'todo'
  },
  {
    id: 'SQ-002',
    name: 'A Plant With an API',
    description: 'Your monstera needs water. Naturally, it should send a webhook.',
    estimatedCost: '$85 + one plant',
    repositoryLikelihood: 94,
    temperament: 'Needs regular attention',
    color: 'oklch(0.9 0.075 155)',
    illustration: 'plant'
  },
  {
    id: 'SQ-003',
    name: 'The Niche Newsletter',
    description: 'Weekly deep dives into something eleven people care deeply about.',
    estimatedCost: '$0 + every Sunday',
    repositoryLikelihood: 62,
    temperament: 'Very vocal',
    color: 'oklch(0.92 0.065 60)',
    illustration: 'letter'
  },
  {
    id: 'SQ-004',
    name: 'Yet Another Indie Game',
    description: 'A cozy little farming game. With crafting. And multiplayer. And lore.',
    estimatedCost: '$150 + your evenings',
    repositoryLikelihood: 98,
    temperament: 'Prone to scope creep',
    color: 'oklch(0.9 0.065 300)',
    illustration: 'game'
  },
  {
    id: 'SQ-005',
    name: 'The Personal Website Rebuild',
    description: 'This time, the tech stack will finally capture your personality.',
    estimatedCost: '$12 / year (again)',
    repositoryLikelihood: 100,
    temperament: 'Never quite finished',
    color: 'oklch(0.93 0.1 100)',
    illustration: 'website'
  },
  {
    id: 'SQ-006',
    name: 'A Bot That Judges Your Coffee',
    description: 'Computer vision meets your $6 latte. It has some strong opinions.',
    estimatedCost: '$40 + API credits',
    repositoryLikelihood: 87,
    temperament: 'A little opinionated',
    color: 'oklch(0.9 0.065 25)',
    illustration: 'coffee'
  }
];

const illustrations = {
  todo: '<g transform="rotate(-8 65 60)"><rect x="35" y="17" width="65" height="86" rx="6" fill="var(--color-surface)"/><rect x="53" y="12" width="29" height="12" rx="4" fill="var(--idea-color)"/><path d="m46 41 4 4 7-9m7 5h23M46 60h10m8 0h23M46 77h10m8 0h16"/><path d="M52 90q10 8 20 0"/></g><path d="m23 30-6-6m94 61 7 2m-8-59 5-6"/>',
  plant: '<path d="M48 77h42l-6 30H54z" fill="var(--color-surface)"/><path d="M69 77V39M69 61C40 65 35 45 37 37c20-1 31 9 32 24ZM69 47c-1-21 12-31 29-29 1 18-9 30-29 29Z" fill="var(--color-surface)"/><path d="m43 44 26 17m0-14 22-21M60 88v2m17-2v2m-13 7q5 4 10 0M20 63l-8 7 8 7m94-14 8 7-8 7"/>',
  letter: '<g transform="rotate(7 68 60)"><path d="M25 44h85v57H25z" fill="var(--color-surface)"/><path d="m25 44 42 33 43-33M25 101l30-33m55 33L80 68"/><path d="M39 54V18h58v36L67 77Z" fill="var(--color-surface)"/><path d="M49 31h37M49 41h37M49 51h19"/><circle cx="78" cy="58" r="1"/><circle cx="58" cy="58" r="1"/><path d="M62 65q6 4 12 0"/></g>',
  game: '<path d="M40 39h57c13 0 20 16 23 38 3 21-11 23-24 5H43C30 100 16 98 19 77c3-22 8-38 21-38Z" fill="var(--color-surface)"/><path d="M44 51v23M33 62h23M63 39V28h20V17"/><circle cx="96" cy="55" r="4"/><circle cx="105" cy="69" r="4"/><path d="M65 67q5 5 10 0m-11-10v2m12-2v2m-55-31-4-5m98 8 4-6"/>',
  website: '<g transform="rotate(-5 68 60)"><rect x="17" y="24" width="104" height="73" rx="5" fill="var(--color-surface)"/><path d="M17 40h104M26 32h1m7 0h1m7 0h1M32 54h30m-30 9h41m-41 9h24"/><rect x="83" y="52" width="23" height="25" rx="3" fill="var(--idea-color)"/><path d="m85 88 12 23 3-11 11-4Z" fill="var(--color-surface)"/></g><path d="m19 14-5-5m102 7 5-7"/>',
  coffee: '<path d="M36 42h61v35c0 18-12 28-30 28S36 95 36 77Z" fill="var(--color-surface)"/><path d="M97 48h6c24 0 21 34-6 32M31 107h72M49 30c-10-11 10-13 0-23m18 23c-10-11 10-13 0-23m18 23c-10-11 10-13 0-23M48 63l12 4m14 0 12-4m-33 7v2m27-2v2M60 87q7-8 14 0"/>'
};
const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20S3 14 3 8a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6-9 12-9 12Z"/></svg>';
const check = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
const adopted = new Set();
let activeFilter = 'all';
const grid = document.querySelector('#ideas-grid');
const status = document.querySelector('#status');

function renderIdeas() {
  const visibleIdeas = adaptedIdeas.filter(idea => activeFilter === 'all' || adopted.has(idea.id));
  grid.innerHTML = visibleIdeas.map(idea => {
    const isAdopted = adopted.has(idea.id);
    return `<article class="idea-card" style="--idea-color: ${idea.color}" aria-labelledby="title-${idea.id}">
      <div class="idea-art"><span class="idea-id">${idea.id}</span><svg viewBox="0 0 140 120" aria-hidden="true">${illustrations[idea.illustration]}</svg><span class="idea-tag">${idea.temperament}</span></div>
      <div class="card-content"><h3 id="title-${idea.id}">${idea.name}</h3><p class="idea-description">${idea.description}</p>
      <dl class="idea-facts"><div class="fact-row"><dt>Estimated cost</dt><dd>${idea.estimatedCost}</dd></div><div class="fact-row"><dt>Becomes another GitHub repo</dt><dd>${idea.repositoryLikelihood}%</dd></div><div class="repo-meter" aria-hidden="true" style="--likelihood: ${idea.repositoryLikelihood}%"><span></span></div></dl>
      <button class="adopt-button" type="button" data-adopt="${idea.id}" aria-pressed="${isAdopted}" aria-label="${isAdopted ? 'Release' : 'Adopt'} ${idea.name}"><span>${isAdopted ? 'Adopted! (release idea)' : 'Adopt this idea'}</span>${isAdopted ? check : heart}</button></div>
    </article>`;
  }).join('');
  document.querySelector('#empty-state').hidden = visibleIdeas.length !== 0;
  document.querySelector('#adopted-count').textContent = adopted.size;
  document.querySelector('#filter-count').textContent = adopted.size;
  const remaining = adaptedIdeas.length - adopted.size;
  document.querySelector('#availability').textContent = remaining === 0 ? 'Everyone found a home!' : `${remaining} ${remaining === 1 ? 'idea' : 'ideas'}, zero obligations`;
}

// Adoptions stay in memory on this page; nothing is transmitted or stored.
grid.addEventListener('click', event => {
  const button = event.target.closest('[data-adopt]');
  if (!button) return;
  const id = button.dataset.adopt;
  const idea = adaptedIdeas.find(item => item.id === id);
  if (adopted.has(id)) {
    adopted.delete(id);
    status.textContent = `${idea.name} is looking for a home again. No hard feelings.`;
  } else {
    adopted.add(id);
    status.textContent = `${idea.name} is yours! Your actual to-do list will understand.`;
  }
  renderIdeas();
  const nextFocus = grid.querySelector(`[data-adopt="${id}"]`) || grid.querySelector('[data-adopt]') || document.querySelector('[data-filter="all"]');
  nextFocus.focus({ preventScroll: true });
});

document.querySelectorAll('[data-filter]').forEach(button => {
  button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach(filterButton => {
      filterButton.setAttribute('aria-pressed', String(filterButton === button));
    });
    status.textContent = '';
    renderIdeas();
  });
});

renderIdeas();
