import { test, expect } from '@playwright/test';
import { driveTrains } from './traffic.js';
import { findObstructions, findTunnelHoles } from './clearance.js';

async function collectRuntimeErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

test('desktop journey starts, moves, and every major control responds', async ({ page }) => {
  const errors = await collectRuntimeErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const start = page.getByRole('button', { name: /board the celestial railway/i });
  await expect(start).toBeEnabled({ timeout: 25_000 });
  await expect(page.locator('#startupError')).toBeHidden();
  await expect(page.locator('#fatalError')).toBeHidden();
  await start.click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 3_000 });
  await expect(page.locator('#world canvas')).toBeVisible();

  const firstSpeed = Number(await page.locator('#speedValue').textContent());
  await page.waitForTimeout(1_600);
  const secondSpeed = Number(await page.locator('#speedValue').textContent());
  expect(Number.isFinite(firstSpeed)).toBeTruthy();
  expect(Number.isFinite(secondSpeed)).toBeTruthy();
  expect(secondSpeed).toBeGreaterThan(0);

  const trainNames = new Set();
  for (let index = 0; index < 6; index += 1) {
    trainNames.add(await page.locator('#trainName').innerText());
    await page.locator('#hornButton').dispatchEvent('pointerdown', { pointerId: index + 10 });
    await page.waitForTimeout(60);
    await page.locator('#hornButton').dispatchEvent('pointerup', { pointerId: index + 10 });
    await page.locator('#nextTrain').click();
  }
  expect(trainNames.size).toBe(6);

  const originalCamera = await page.locator('#cameraLabel').innerText();
  await page.locator('#cameraButton').click();
  await expect(page.locator('#cameraLabel')).not.toHaveText(originalCamera);

  // Every camera label must fit inside its button; map mode opens the map, which Escape closes.
  for (let index = 0; index < 8; index += 1) {
    const fits = await page.locator('#cameraLabel').evaluate((label) => label.scrollWidth <= label.clientWidth + 1);
    expect(fits, await page.locator('#cameraLabel').innerText()).toBeTruthy();
    await page.locator('#cameraButton').dispatchEvent('click');
    if (await page.locator('#mapPanel').isVisible()) {
      await page.keyboard.press('Escape');
      await expect(page.locator('#mapPanel')).toBeHidden();
    }
  }

  await page.locator('#mapButton').click();
  await expect(page.locator('#mapPanel')).toBeVisible();
  expect(await page.locator('#destinationList button').count()).toBeGreaterThanOrEqual(8);
  const panelBox = await page.locator('#mapPanel .panel-shell').boundingBox();
  for (const button of await page.locator('#destinationList button').all()) {
    const box = await button.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
  }
  const fps = Number(await page.locator('#fpsValue').innerText());
  expect(fps).toBeGreaterThan(0);
  await page.locator('[data-close="mapPanel"]').click();
  await expect(page.locator('#mapPanel')).toBeHidden();

  await page.locator('#settingsButton').click();
  await page.locator('#weatherSelect').selectOption('storm');
  await page.locator('#timeSelect').selectOption('night');
  await page.locator('#qualitySelect').selectOption('low');
  await expect(page.locator('#settingsPanel')).toBeVisible();
  await page.locator('[data-close="settingsPanel"]').click();

  await page.locator('#autoButton').click();
  await page.locator('#powerControl').fill('35');
  await page.locator('#brakeControl').fill('15');
  await expect(page.locator('#operationMode')).toContainText('MANUAL');
  await page.locator('#switchButton').click();
  await expect(page.locator('#switchLabel')).not.toHaveText('MEADOW');
  await page.locator('#hornButton').click();

  const canvasSize = await page.locator('#world canvas').evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
  expect(canvasSize.width).toBeGreaterThan(500);
  expect(canvasSize.height).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test('Android mobile profile keeps touch UI reachable and stable', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 412, height: 915 },
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2.625,
  });
  const errors = await collectRuntimeErrors(page);
  await page.goto('/');
  const start = page.getByRole('button', { name: /board the celestial railway/i });
  await expect(start).toBeEnabled({ timeout: 25_000 });
  await start.click();
  await expect(page.locator('#hud')).toBeVisible();
  await page.waitForTimeout(1_000);

  const layout = await page.evaluate(() => {
    const ids = ['cameraButton', 'mapButton', 'settingsButton', 'drive-console', 'previousTrain', 'nextTrain'];
    return ids.map((id) => {
      const element = id === 'drive-console' ? document.querySelector('.drive-console') : document.getElementById(id);
      const rect = element.getBoundingClientRect();
      return { id, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    });
  });
  layout.forEach((item) => {
    expect(item.left, item.id).toBeGreaterThanOrEqual(-1);
    expect(item.right, item.id).toBeLessThanOrEqual(413);
    expect(item.top, item.id).toBeGreaterThanOrEqual(-1);
    expect(item.bottom, item.id).toBeLessThanOrEqual(916);
    expect(item.width, item.id).toBeGreaterThan(25);
    expect(item.height, item.id).toBeGreaterThan(25);
  });

  await page.locator('#cameraButton').click();
  await page.locator('#nextTrain').click();
  await page.locator('#mapButton').click();
  await expect(page.locator('#mapPanel')).toBeVisible();
  await page.locator('[data-close="mapPanel"]').click();
  expect(errors).toEqual([]);
});

test('the lines reach every climate, with clear track and tunnels through the mountains', async ({ page }) => {
  const errors = await collectRuntimeErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /board the celestial railway/i })).toBeEnabled({ timeout: 25_000 });
  const world = await page.evaluate(() => {
    const { lands, tunnels, stations } = window.__CJ_DEBUG__;
    return {
      problems: window.__CJ_RAIL_AUDIT__,
      biomes: lands.map((land) => land.biome).sort(),
      tunnels: tunnels.length,
      served: lands.every((land) => stations.some(({ position }) => Math.hypot(position.x - land.x, position.z - land.z) < land.radius)),
    };
  });
  expect(world.problems).toEqual([]);
  expect(world.biomes).toEqual(['beach', 'desert', 'frost', 'pine', 'storm']);
  expect(world.tunnels).toBeGreaterThanOrEqual(4);
  expect(world.served).toBeTruthy();
  await expect(page.locator('#weatherSelect')).toHaveValue('auto');
  expect(errors).toEqual([]);
});

test('no scenery stands in the path of the trains and no mountain has a hole above its tunnel', async ({ page }) => {
  const errors = await collectRuntimeErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /board the celestial railway/i })).toBeEnabled({ timeout: 25_000 });
  await page.evaluate(() => window.__CJ_DEBUG__.renderer.setAnimationLoop(null));
  expect(await page.evaluate(() => window.__CJ_DEBUG__.lands.reduce((sum, land) => sum + land.mouths.length, 0))).toBe(10);
  expect(await page.evaluate(findTunnelHoles)).toEqual([]);
  expect(await page.evaluate(findObstructions)).toEqual([]);
  expect(errors).toEqual([]);
});

test('trains never touch, however they are driven, and traffic keeps flowing', async ({ page }) => {
  const errors = await collectRuntimeErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /board the celestial railway/i })).toBeEnabled({ timeout: 25_000 });
  await page.evaluate(() => window.__CJ_DEBUG__.renderer.setAnimationLoop(null));
  const timetable = await page.evaluate(driveTrains, { style: 'auto', minutes: 60, seed: 7 });
  expect(timetable.crashes).toEqual([]);
  expect(timetable.closest).toBeGreaterThan(5);
  expect(timetable.longestWait).toBeLessThan(90);
  expect(timetable.worstJump).toBeLessThan(0.5);
  for (const seed of [11, 99, 2024]) {
    const reckless = await page.evaluate(driveTrains, { style: 'reckless', minutes: 60, seed });
    expect(reckless.crashes).toEqual([]);
    expect(reckless.closest).toBeGreaterThan(5);
    expect(reckless.worstJump).toBeLessThan(0.5);
  }
  expect(errors).toEqual([]);
});

test('the autopilot works its controls smoothly and never fights a hand on them', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = await collectRuntimeErrors(page);
  await page.goto('/');
  const start = page.getByRole('button', { name: /board the celestial railway/i });
  await expect(start).toBeEnabled({ timeout: 25_000 });
  await page.evaluate(() => window.__CJ_DEBUG__.renderer.setAnimationLoop(null));
  const rides = await page.evaluate(() => {
    const { trains, updateTrainPhysics } = window.__CJ_DEBUG__;
    const rides = trains.map((train) => ({ name: train.name, reversals: 0, biggest: 0, both: 0, last: train.throttle - train.brake, peak: train.throttle - train.brake, heading: 0 }));
    for (let step = 0; step < 60 * 60 * 5; step += 1) {
      trains.forEach((train, index) => {
        updateTrainPhysics(train, 1 / 60);
        const ride = rides[index];
        const now = train.throttle - train.brake;
        // A reversal is any swing back of 1%, the least the console can show, however slowly it comes.
        if ((now - ride.peak) * ride.heading >= 0) { ride.heading ||= Math.sign(now - ride.peak); ride.peak = now; }
        else if (Math.abs(now - ride.peak) >= 0.01) { ride.reversals += 1; ride.heading *= -1; ride.peak = now; }
        ride.biggest = Math.max(ride.biggest, Math.abs(now - ride.last));
        if (train.throttle > 0.02 && train.brake > 0.02) ride.both += 1;
        ride.last = now;
      });
    }
    return rides;
  });
  rides.forEach((ride) => {
    expect(ride.reversals / 5, `${ride.name} changes its mind`).toBeLessThan(12);
    expect(ride.biggest, `${ride.name} jumps`).toBeLessThan(0.05);
    expect(ride.both, `${ride.name} drives against its brake`).toBe(0);
  });

  await start.evaluate((button) => button.click());
  const held = await page.evaluate(() => {
    const { animate, trains, state } = window.__CJ_DEBUG__;
    const slider = document.getElementById('powerControl');
    const train = trains[state.selectedTrain];
    train.auto = true;
    slider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    slider.value = 33;
    animate();
    const during = Number(slider.value);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    animate();
    return { during, after: Number(slider.value), throttle: train.throttle, auto: train.auto };
  });
  expect(held).toEqual({ during: 33, after: 33, throttle: 0.33, auto: false });

  const lean = await page.evaluate(async () => {
    const { animate, setCameraMode, getCab, camera } = window.__CJ_DEBUG__;
    setCameraMode(1);
    for (let wait = 0; wait < 100 && !getCab(); wait += 1) { await new Promise((resolve) => { setTimeout(resolve, 150); }); animate(); }
    const across = () => { animate(); return getCab().train.parts[0].root.worldToLocal(camera.position.clone()).x; };
    const button = document.getElementById('leanButton');
    const result = [across()];
    button.click(); result.push(across());
    button.click(); result.push(across());
    return result;
  });
  expect(lean[0]).toBeGreaterThan(-2.4);
  expect(lean[1]).toBeLessThan(-3);
  expect(lean[2]).toBeGreaterThan(-2.4);
  expect(errors).toEqual([]);
  await context.close();
});

test('the film camera always sees the train, and seasons, lake and mist are in place', async ({ page }) => {
  const errors = await collectRuntimeErrors(page);
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto('/');
  const start = page.getByRole('button', { name: /board the celestial railway/i });
  await expect(start).toBeEnabled({ timeout: 25_000 });
  const report = await page.evaluate(() => {
    const { renderer, trains, lands, routes, state, film, camera, terrainHeight, updateTrainPhysics, THREE } = window.__CJ_DEBUG__;
    renderer.setAnimationLoop(null);
    const lake = lands.find((land) => land.lake);
    const shots = {};
    const outOfFrame = [];
    let buried = 0;
    const under = {};
    let frames = 0;
    trains.forEach((train, index) => {
      state.selectedTrain = index;
      film.reset();
      // Three minutes of travel per train, without drawing.
      for (let step = 0; step < 3600; step += 1) {
        trains.forEach((other) => updateTrainPhysics(other, 0.05));
        if (step % 2) continue;
        const { eye, look, fov, name } = film.update(train, 0.1);
        frames += 1;
        shots[name] = (shots[name] || 0) + 1;
        if (name === 'tunnel') continue; // the view rides inside the bore instead
        if (terrainHeight(eye.x, eye.z) > eye.y) { buried += 1; under[name] = (under[name] || 0) + 1; }
        camera.position.copy(eye);
        camera.fov = fov * 1.22;
        camera.updateProjectionMatrix();
        camera.lookAt(look);
        camera.updateMatrixWorld();
        const seen = train.parts.some(({ root }) => { const point = root.position.clone().add(new THREE.Vector3(0, 4, 0)).project(camera); return point.z < 1 && Math.abs(point.x) < 1.25 && Math.abs(point.y) < 1.1; });
        if (!seen) outOfFrame.push(`${train.name}: ${name}`);
      }
    });
    return { shots, frames, outOfFrame: outOfFrame.length, examples: [...new Set(outOfFrame)], buried, under, lake: Boolean(lake), dry: lake.heightAt(lake.lake.x, lake.lake.z) < lake.lake.level - 2, onLine: Math.min(...lake.vergeSamples.map((sample) => lake.lakeAt(sample.x, sample.z))), routes: routes.length };
  });
  expect(Object.keys(report.shots).length).toBeGreaterThanOrEqual(5);
  expect(report.outOfFrame / report.frames, report.examples.join(', ')).toBeLessThan(0.04);
  expect(report.buried / report.frames, JSON.stringify([report.under, report.shots])).toBeLessThan(0.02);
  expect(report.lake && report.dry).toBeTruthy();
  expect(report.onLine).toBeGreaterThan(1.1);

  await start.evaluate((button) => button.click());
  await page.evaluate(() => { const { setCameraMode, animate } = window.__CJ_DEBUG__; setCameraMode(8); animate(); animate(); });
  await expect(page.locator('body')).toHaveClass(/quiet/, { timeout: 8000 });
  await page.mouse.click(200, 300);
  await expect(page.locator('body')).not.toHaveClass(/quiet/);
  expect(errors).toEqual([]);
});

test('people and animals live and move on every landmass', async ({ page }) => {
  const errors = await collectRuntimeErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /board the celestial railway/i })).toBeEnabled({ timeout: 25_000 });
  const life = await page.evaluate(() => {
    const { lands, skyLife, renderer } = window.__CJ_DEBUG__;
    renderer.setAnimationLoop(null);
    return lands.map((land) => ['people', 'wildlife'].map((kind) => {
      const agents = skyLife[kind].map((being) => being.agent).filter((agent) => agent?.island.land === land);
      const from = agents.map((agent) => agent.position.clone());
      for (let step = 0; step < 400; step += 1) skyLife.update(0.05, step * 0.05, agents[0].position, () => false);
      return {
        kind, biome: land.biome, count: agents.length,
        moved: agents.some((agent, index) => agent.position.distanceTo(from[index]) > 1),
        grounded: agents.every((agent) => Math.abs(agent.position.y - land.heightAt(agent.position.x, agent.position.z)) < 0.3),
      };
    })).flat();
  });
  expect(life).toHaveLength(10);
  life.forEach((entry) => {
    expect(entry.count, `${entry.biome} ${entry.kind}`).toBeGreaterThan(2);
    expect(entry.moved, `${entry.biome} ${entry.kind} move`).toBeTruthy();
    expect(entry.grounded, `${entry.biome} ${entry.kind} on the ground`).toBeTruthy();
  });
  expect(errors).toEqual([]);
});

for (const [index, kind] of [[0, 'steam'], [1, 'streamline'], [3, 'mail'], [4, 'freight'], [5, 'tram']]) {
  test(`the ${kind} cab turns a full circle and its levers drive the train`, async ({ page }) => {
    const errors = await collectRuntimeErrors(page);
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.goto('/');
    await page.locator('#qualitySelect').evaluate((select) => { select.value = 'low'; select.dispatchEvent(new Event('change')); });
    await expect(page.locator('#startButton')).toBeEnabled({ timeout: 25_000 });
    await page.evaluate((train) => { window.__CJ_DEBUG__.state.selectedTrain = train; }, index);
    await page.locator('#startButton').click();
    await expect(page.locator('#loading')).toBeHidden();
    await page.locator('#cameraButton').click();
    await expect(page.locator('#cameraLabel')).toHaveText('CAB');
    await page.waitForFunction(() => window.__CJ_DEBUG__.getCab(), null, { timeout: 30_000 });

    // Drag across empty glass until the driver has looked all the way round.
    const start = await page.evaluate(() => window.__CJ_DEBUG__.getCab().targetYaw);
    for (let sweep = 0; sweep < 7; sweep += 1) {
      await page.evaluate(() => { const cab = window.__CJ_DEBUG__.getCab(); cab.targetPitch = cab.pitch = 1.2; window.__CJ_DEBUG__.animate(); });
      await page.mouse.move(120, 330);
      await page.mouse.down();
      await page.mouse.move(880, 330);
      await page.mouse.up();
    }
    const cab = await page.evaluate((from) => {
      const { getCab, animate, camera, trains, state, THREE } = window.__CJ_DEBUG__;
      const view = getCab();
      const engine = trains[state.selectedTrain].parts[0].root;
      animate();
      const eye = engine.worldToLocal(camera.position.clone());
      const needle = view.moving.find((part) => part.value === 'speed').pivot;
      return {
        turned: Math.abs(view.targetYaw - from), mode: state.cameraMode, aboard: eye.distanceTo(new THREE.Vector3(...view.info.eye)),
        needle: (Math.PI * 0.75 - needle.rotation.z) / (Math.PI * 1.5), speed: (trains[state.selectedTrain].speed * 3.6) / 160,
        shell: view.body.every(({ mesh, material }) => !mesh.visible || mesh.material !== material),
      };
    }, start);
    expect(cab.turned).toBeGreaterThan(Math.PI * 2);
    expect(cab.mode).toBe(1);
    expect(cab.aboard).toBeLessThan(0.05);
    expect(Math.abs(cab.needle - cab.speed)).toBeLessThan(0.05);
    expect(cab.shell).toBeTruthy();

    // Face each lever, then pull it with the mouse.
    for (const [drive, pull, check] of [['throttle', 130, (value) => value < 0.6], ['brake', -130, (value) => value > 0.4]]) {
      const grip = await page.evaluate((name) => {
        const { getCab, animate, camera, trains, state, renderer, THREE } = window.__CJ_DEBUG__;
        renderer.setAnimationLoop(null);
        const view = getCab();
        const train = trains[state.selectedTrain];
        train.auto = false; train.throttle = 1; train.brake = 0; train.speed = 0;
        animate();
        const box = new THREE.Box3().setFromObject(view.moving.find((part) => part.drive === name).pivot);
        const local = train.parts[0].root.worldToLocal(box.getCenter(new THREE.Vector3())).sub(new THREE.Vector3(...view.info.eye));
        view.yaw = view.targetYaw = Math.atan2(-local.x, -local.z);
        view.pitch = view.targetPitch = Math.atan2(local.y, Math.hypot(local.x, local.z));
        animate();
        camera.updateMatrixWorld();
        const point = new THREE.Box3().setFromObject(view.moving.find((part) => part.drive === name).pivot).getCenter(new THREE.Vector3()).project(camera);
        return { x: (point.x + 1) * 500, y: (1 - point.y) * 320 };
      }, drive);
      await page.mouse.move(grip.x, grip.y);
      await page.mouse.down();
      await page.mouse.move(grip.x, grip.y + pull);
      await page.mouse.up();
      const value = await page.evaluate((name) => { const { trains, state } = window.__CJ_DEBUG__; return trains[state.selectedTrain][name]; }, drive);
      expect(check(value), `${drive} is ${value}`).toBeTruthy();
    }

    // Leaving puts the closed exterior back.
    await page.locator('#cameraButton').dispatchEvent('click');
    const outside = await page.evaluate(() => {
      const { trains, state, animate, getCab } = window.__CJ_DEBUG__;
      animate();
      return { gone: !getCab(), body: trains[state.selectedTrain].cab.body.every(({ mesh, material }) => mesh.visible && mesh.material === material) };
    });
    expect(outside).toEqual({ gone: true, body: true });
    expect(errors).toEqual([]);
  });
}
