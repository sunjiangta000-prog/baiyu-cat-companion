/* Finite sprite blends for the local kitten. A new atlas crop is painted only
   into a hidden layer; rapid controller updates never overwrite a visible one. */
(() => {
  'use strict';

  function create({ actor, actionLayers, walkLayer, duration = 85 }) {
    const nodes = [...actionLayers, walkLayer];
    const additive = typeof CSS !== 'undefined' && CSS.supports('mix-blend-mode', 'plus-lighter');
    let current = null, blend = null, queued = null, timer = 0;
    let latestInput = null, drive = { speed: 0, stride: 0, moving: false };
    let suspended = false, destroyed = false;
    let generation = 0;
    actor.classList.add('has-pet-renderer');
    nodes.forEach(node => {
      node.classList.remove('is-visible');
      node.style.transition = 'none';
      node.style.opacity = '0';
    });

    function descriptor(input) {
      const kind = input.pose === 'walk' ? 'walk' : 'action';
      const frame = kind === 'walk' ? 'walk' : String(input.frame ?? 0);
      // Accumulated travelled distance retains the gait across stops. Each
      // visible layer owns a frozen frame; actor.data-step cannot repaint it.
      const walkFrame = ((Math.floor(drive.stride / 11) % 4) + 4) % 4;
      const facing = input.facing < 0 ? -1 : 1;
      return { kind, frame, walkFrame, facing, reduced: Boolean(input.reduced),
        key: kind + ':' + (kind === 'walk' ? walkFrame : frame) + ':' + facing };
    }

    function paint(node, spec) {
      node.classList.toggle('pet-pose-action', spec.kind === 'action');
      node.classList.toggle('pet-pose-walk', spec.kind === 'walk');
      node.dataset.actionFrame = spec.frame;
      if (spec.kind === 'walk') node.dataset.walkFrame = String(spec.walkFrame);
      else delete node.dataset.walkFrame;
      node.style.scale = spec.facing + ' 1';
    }

    function finish(continueQueue = true) {
      if (!blend) return;
      clearTimeout(timer);
      timer = 0;
      const completed = blend;
      blend = null;
      completed.from.node.style.transition = 'none';
      completed.from.node.style.opacity = '0';
      completed.to.node.style.transition = 'none';
      completed.to.node.style.opacity = '1';
      current = completed.to;
      actor.dataset.visualTransition = 'idle';
      const next = queued;
      queued = null;
      if (continueQueue && next && next.key !== current.spec.key && !suspended && !destroyed) start(next);
    }

    function start(spec) {
      const node = nodes.find(candidate => candidate !== current?.node);
      node.style.transition = 'none';
      node.style.opacity = '0';
      paint(node, spec);
      const incoming = { node, spec };
      actor.dataset.visualFrame = spec.frame;
      actor.dataset.visualWalkFrame = spec.kind === 'walk' ? String(spec.walkFrame) : '';
      if (!current || spec.reduced || !additive) {
        // Older engines without additive blending get a single opaque swap,
        // never two source-over fades that dim the pet halfway through.
        nodes.forEach(other => { other.style.opacity = other === node ? '1' : '0'; });
        current = incoming;
        actor.dataset.visualTransition = 'idle';
        return;
      }
      const previous = current;
      blend = { from: previous, to: incoming };
      actor.dataset.visualTransition = 'blend';
      // Commit the hidden crop before starting matching opacity transitions.
      // The isolated plus-lighter group keeps overlapping opaque pixels at
      // alpha 1 throughout (ordinary source-over gives alpha .75 halfway).
      void node.offsetWidth;
      // A walking frame lasts about 67ms at top speed. Its blend must finish
      // before the next step, instead of accumulating the 85ms action fades.
      const walkingStep = previous.spec.kind === 'walk' && spec.kind === 'walk' && previous.spec.facing === spec.facing;
      const blendDuration = walkingStep ? Math.max(24, Math.min(46, 6050 / Math.max(1, Math.abs(drive.speed)))) : duration;
      const transition = 'opacity ' + blendDuration + 'ms linear';
      previous.node.style.transition = node.style.transition = transition;
      previous.node.style.opacity = '0';
      node.style.opacity = '1';
      const token = ++generation;
      timer = setTimeout(() => { if (generation === token) finish(); }, blendDuration + (walkingStep ? 8 : 20));
    }

    function apply(spec) {
      if (destroyed || suspended) return;
      if (spec.reduced) {
        clearTimeout(timer);
        timer = 0;
        generation++;
        blend = queued = null;
        nodes.forEach(node => { node.style.transition = 'none'; node.style.opacity = '0'; });
        current = null;
        start(spec);
      } else if (blend) {
        // At most one latest pose waits. Neither visible crop is repainted
        // and old queued poses are discarded when the controller changes mind.
        queued = spec.key === blend.to.spec.key ? null : spec;
      } else if (!current || current.spec.key !== spec.key) {
        start(spec);
      }
    }

    function set(input) {
      if (destroyed) return;
      latestInput = { ...input };
      apply(descriptor(latestInput));
    }

    function setMotion(input) {
      if (destroyed) return;
      if (Number.isFinite(input.speed)) drive.speed = input.speed;
      if (Number.isFinite(input.stride)) drive.stride = input.stride;
      if (typeof input.moving === 'boolean') drive.moving = input.moving;
      if (latestInput?.pose === 'walk' && !latestInput.reduced) apply(descriptor(latestInput));
    }

    function suspend(value) {
      if (destroyed || suspended === Boolean(value)) return;
      suspended = Boolean(value);
      actor.classList.toggle('pet-renderer-suspended', suspended);
      if (suspended) {
        // The controller calls this after hiding the actor/page. Settle the
        // finite fade offscreen and retain only the latest logical request.
        finish(false);
        clearTimeout(timer); timer = 0; generation++; queued = null;
        actor.dataset.visualTransition = 'paused';
      } else if (latestInput) {
        apply(descriptor(latestInput));
        if (!blend) actor.dataset.visualTransition = 'idle';
      }
    }

    function destroy() {
      destroyed = true;
      clearTimeout(timer);
      timer = 0;
      generation++;
      blend = queued = null;
      nodes.forEach(node => { node.style.transition = 'none'; });
    }

    return Object.freeze({ set, setMotion, suspend, destroy });
  }

  window.PetVisual = Object.freeze({ create });
})();
