const catalogSearch = document.querySelector('#items-search');
const catalogType = document.querySelector('#items-type');
const catalogBiome = document.querySelector('#items-biome');
const catalogScenario = document.querySelector('#items-scenario');
const catalogWeight = document.querySelector('#items-weight');
const catalogHunger = document.querySelector('#items-hunger');
const catalogStamina = document.querySelector('#items-stamina');
const catalogPoison = document.querySelector('#items-poison');
const catalogDamage = document.querySelector('#items-damage');
const catalogRows = [...document.querySelectorAll('.items-catalog-row')];
const catalogSections = [...document.querySelectorAll('[data-items-section]')];
const catalogFilters = [...document.querySelectorAll('[data-catalog-category]')];
const catalogCount = document.querySelector('#items-result-count');
const catalogEmpty = document.querySelector('#items-empty');

function normalizeCatalogValue(value) {
  return String(value ?? '').trim().toLowerCase();
}

function numericCatalogValue(value) {
  const match = String(value ?? '').replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function matchesRange(value, range) {
  if (!range) return true;
  const number = numericCatalogValue(value);
  if (number === null) return false;
  if (range === 'low') return number <= 5;
  if (range === 'medium') return number > 5 && number <= 20;
  return number > 20;
}

function updateCatalog() {
  const query = normalizeCatalogValue(catalogSearch?.value);
  const type = normalizeCatalogValue(catalogType?.value);
  const biome = normalizeCatalogValue(catalogBiome?.value);
  const scenario = normalizeCatalogValue(catalogScenario?.value);
  const weight = normalizeCatalogValue(catalogWeight?.value);
  const hunger = normalizeCatalogValue(catalogHunger?.value);
  const stamina = normalizeCatalogValue(catalogStamina?.value);
  const poison = normalizeCatalogValue(catalogPoison?.value);
  const damage = normalizeCatalogValue(catalogDamage?.value);
  const category = document.querySelector('[data-catalog-category].is-active')?.dataset.catalogCategory ?? 'all';
  let visible = 0;

  catalogRows.forEach((row) => {
    const matchesQuery = !query || row.dataset.search.includes(query);
    const matchesType = !type || row.dataset.type.includes(type);
    const matchesBiome = !biome || row.dataset.biome.split(', ').includes(biome) || row.dataset.biome.includes(biome);
    const matchesCategory = category === 'all' || row.dataset.category === category;
    const matchesScenario = !scenario || row.dataset.scenarios.split(',').includes(scenario);
    const matches = matchesQuery && matchesType && matchesBiome && matchesCategory
      && matchesRange(row.dataset.weight, weight) && matchesRange(row.dataset.hunger, hunger)
      && matchesRange(row.dataset.stamina, stamina) && matchesRange(row.dataset.poison, poison)
      && (!damage || row.dataset.damage === damage)
      && matchesScenario;
    row.classList.toggle('is-hidden', !matches);
    if (matches) visible += 1;
  });

  catalogSections.forEach((section) => {
    section.classList.toggle('is-empty', !section.querySelector('.items-catalog-row:not(.is-hidden)'));
  });
  if (catalogCount) catalogCount.textContent = `${visible} ${catalogCount.dataset.resultLabel}`;
  if (catalogEmpty) catalogEmpty.hidden = visible !== 0;
}

catalogFilters.forEach((button) => {
  button.addEventListener('click', () => {
    catalogFilters.forEach((candidate) => candidate.classList.toggle('is-active', candidate === button));
    updateCatalog();
  });
});

catalogSearch?.addEventListener('input', updateCatalog);
catalogType?.addEventListener('change', updateCatalog);
catalogBiome?.addEventListener('change', updateCatalog);
catalogScenario?.addEventListener('change', updateCatalog);
catalogWeight?.addEventListener('change', updateCatalog);
catalogHunger?.addEventListener('change', updateCatalog);
catalogStamina?.addEventListener('change', updateCatalog);
catalogPoison?.addEventListener('change', updateCatalog);
catalogDamage?.addEventListener('change', updateCatalog);
updateCatalog();
