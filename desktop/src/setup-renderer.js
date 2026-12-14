const setup = window.companionSetup;
const element = (id) => document.getElementById(id);
const choose = element('choose');
const siteFile = element('site-file');
const docker = element('docker');
const guide = element('guide');
const start = element('start');
const finish = element('finish');
const progress = element('progress');
const error = element('error');
const steps = ['site-step', 'docker-step', 'finish-step'].map(element);
let origin;
let configured = false;
let ready = false;
let complete = false;
let busy = false;
let recovering = false;

function render() {
  const currentStep = complete ? steps.length : !origin ? 0 : ready ? 2 : 1;
  for (const [index, step] of steps.entries()) {
    step.dataset.state = index < currentStep ? 'complete' : 'pending';
    if (index === currentStep) step.setAttribute('aria-current', 'step');
    else step.removeAttribute('aria-current');
  }
  element('origin').hidden = !origin;
  element('origin').textContent = origin ?? '';
  element('site-instructions').hidden = Boolean(origin);
  choose.hidden = configured;
  choose.disabled = busy || complete;
  docker.disabled = busy || !origin || complete;
  guide.disabled = busy || complete;
  start.disabled = busy || complete;
  finish.disabled = busy || !origin || !ready || complete;
  finish.hidden = complete;
  finish.textContent = recovering ? 'Retry member prover' : configured ? 'Finish setup' : 'Trust this site and finish';
  element('finish-instructions').hidden = configured || complete;
  element('complete').hidden = !complete;
}

async function act(action, handle) {
  busy = true;
  render();
  error.textContent = '';
  try {
    const result = await action();
    if (result.error) error.textContent = result.error;
    else handle(result);
  } catch {
    error.textContent = 'Setup could not continue. Try again.';
  } finally {
    busy = false;
    render();
  }
}

choose.addEventListener('click', () => siteFile.click());
siteFile.addEventListener('change', () => {
  const file = siteFile.files[0];
  siteFile.value = '';
  if (!file) return;
  if (file.size > 4096) {
    error.textContent = 'The site setup file is too large.';
    return;
  }
  void act(async () => setup.choose(await file.text()), (result) => {
    if (result.origin !== origin) {
      ready = false;
      progress.textContent = '';
    }
    origin = result.origin;
  });
});
docker.addEventListener('click', () => {
  ready = false;
  progress.textContent = 'Checking Docker…';
  void act(setup.prepareDocker, (result) => {
    ready = result.ready;
    progress.textContent = 'Docker and the Midnight image are ready.';
  }).then(() => { if (!ready) progress.textContent = ''; });
});
guide.addEventListener('click', () => void act(setup.dockerGuide, () => {}));
start.addEventListener('click', () => {
  progress.textContent = 'Starting Docker…';
  void act(setup.startDocker, () => {
    progress.textContent = 'Docker start requested. When Docker is running, check it again.';
  }).then(() => { if (error.textContent) progress.textContent = ''; });
});
finish.addEventListener('click', () => void act(setup.finish, (result) => {
  complete = result.complete;
  progress.textContent = '';
}));
setup.onProgress((message) => { progress.textContent = message; });
setup.onSite((siteOrigin) => { origin = siteOrigin; render(); });
void act(setup.status, (result) => {
  origin = result.origin ?? origin;
  ({ configured, ready } = result);
  recovering = Boolean(result.startupIssue);
  if (recovering) error.textContent = result.startupIssue;
});
