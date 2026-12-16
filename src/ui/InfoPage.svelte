<script lang="ts">
  import { app } from "./state.svelte";
  import { type InfoCopy, infoCopy } from "./info-copy";

  /** Name of the tab Info returns to, or null on the first visit (the button reads "Start"). */
  let { returnTo }: { returnTo: string | null } = $props();

  const t: InfoCopy = infoCopy.en;

  // 24px stroke icons, drawn inline: the CSP allows no icon font.
  const stepIcons = [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", // folder
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 8.5v7l5.5-3.5z", // run
    "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 12.5l2.8 2.8L16.5 9", // mark
    "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5 12 12l9-4.5M12 12v9", // box
  ];
  const privacyIcons = [
    "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 21h8M12 17v4", // this computer
    "M12 3l8 3v6c0 4.6-3.4 8-8 9-4.6-1-8-4.4-8-9V6z", // shield
    "M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h2v-2h2l1.7-1.7A4 4 0 0 1 15 7z", // key
    "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM8 12h8M13 9l3 3-3 3", // move into the box
  ];
</script>

<div class="info">
  <div class="status">
    <span class="code-tag">{t.statusTag}</span>
    <span class="mono muted">{t.statusLine}</span>
    <span class="spacer"></span>
    <span class="mono muted">{t.statusNote}</span>
  </div>

  <div class="body">
    <section class="strip" aria-labelledby="info-title">
      <div class="sprockets" aria-hidden="true"></div>
      <div class="hero">
        <div class="hero-text">
          <span class="eyebrow">{t.heroEyebrow}</span>
          <h1 id="info-title">{t.heroTitle}</h1>
          <p>{t.heroDesc}</p>
        </div>
        <div class="hero-actions">
          <button class="primary cta" onclick={() => app.closeInfo()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            {returnTo ? t.backTo(returnTo) : t.start}
          </button>
          <span class="badge">{t.heroBadge}</span>
        </div>
      </div>
      <div class="sprockets" aria-hidden="true"></div>
    </section>

    <section aria-labelledby="info-steps">
      <div class="section-head">
        <h2 id="info-steps" class="label">{t.stepsHeading}</h2>
        <span class="mono amber">01 — 04</span>
      </div>
      <div class="strip">
        <div class="sprockets" aria-hidden="true"></div>
        <ol class="steps">
          {#each t.steps as step, i (step.title)}
            <li class="tile step">
              <div class="step-top">
                <span class="mono amber num">0{i + 1}</span>
                <span class="icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={stepIcons[i]} /></svg></span>
              </div>
              <h3>{step.title}</h3>
              <p>{step.desc}</p>
              <span class="tag">{step.tag}</span>
            </li>
          {/each}
        </ol>
        <div class="sprockets" aria-hidden="true"></div>
      </div>
    </section>

    <div class="grid2 panels">
      <section class="strip panel-pad" aria-labelledby="info-flags">
        <h2 id="info-flags">{t.flagsHeading}</h2>
        <p class="muted sub">{t.flagsSub}</p>
        <ul class="flags">
          {#each t.flags as flag, i (flag.badge)}
            <li class="tile">
              <span class="pill" class:delete={i < t.flags.length - 1}>{flag.badge}</span>
              <p>{flag.desc}</p>
            </li>
          {/each}
        </ul>
      </section>

      <section class="strip panel-pad" aria-labelledby="info-privacy">
        <h2 id="info-privacy">{t.privacyHeading}</h2>
        <p class="muted sub">{t.privacySub}</p>
        <ul class="privacy">
          {#each t.privacy as item, i (item.title)}
            <li class="tile">
              <span class="icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={privacyIcons[i]} /></svg></span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.desc}</p>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    </div>

    <section class="strip panel-pad" aria-labelledby="info-why">
      <h2 id="info-why">{t.whyHeading}</h2>
      <p class="why">{t.whyBody}</p>
    </section>
  </div>
</div>

<style>
  /* Amber for text: the bright container amber reads on dark, the deeper primary on light. */
  .info { --accent: var(--primary-container); }
  @media (prefers-color-scheme: light) { .info { --accent: var(--primary); } }
  .status {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
    padding: 12px var(--inline); background: var(--surface-low); border-bottom: 1px solid var(--outline-variant);
    font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;
  }
  .body { max-width: var(--page-max); margin: 0 auto; padding: 32px var(--page-pad) 80px; display: grid; gap: 32px; }

  .strip { background: var(--surface-low); border: 1px solid var(--outline-variant); border-radius: var(--r-lg); padding: 16px; display: grid; gap: 16px; }
  .panel-pad { padding: 24px; gap: 0; align-content: start; }
  .tile { background: var(--surface-high); border: 1px solid var(--outline-variant); border-radius: var(--r-lg); }
  .amber { color: var(--accent); }

  .hero {
    background: var(--surface-high); border: 1px solid var(--outline-variant); border-radius: var(--r-lg);
    padding: clamp(20px, 4vw, 32px); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 24px;
  }
  .hero-text { max-width: 42rem; }
  .eyebrow { font: 500 12px/16px var(--font-mono); letter-spacing: 0.2em; text-transform: uppercase; color: var(--accent); }
  h1 { font: 800 clamp(28px, 4vw, 38px)/1.1 var(--font-display); letter-spacing: -0.5px; margin: 8px 0 12px; text-wrap: balance; }
  .hero-text p { color: var(--on-surface-variant); font-size: 15px; line-height: 24px; margin: 0; text-wrap: pretty; }
  .hero-actions { display: grid; gap: 12px; flex: 0 1 auto; min-width: 0; }
  .cta { min-height: 44px; padding: 0 22px; }
  .cta svg { fill: currentColor; stroke: none; }
  .badge {
    padding: 10px 16px; border-radius: var(--r-md); background: var(--surface); border: 1px solid var(--outline-variant);
    font: 400 12px/16px var(--font-mono); color: var(--on-surface-variant); text-align: center;
  }

  .section-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; font-size: 12px; }
  h2.label { font: 500 12px/16px var(--font-mono); text-transform: uppercase; letter-spacing: 0.6px; color: var(--on-surface-variant); margin: 0; }

  ol, ul { list-style: none; margin: 0; padding: 0; }
  .steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
  .step { padding: 20px; display: flex; flex-direction: column; gap: 8px; }
  .step-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .num { font-size: 12px; font-weight: 600; }
  .step h3 { font: 700 18px/24px var(--font-display); margin: 0; }
  .step p { color: var(--on-surface-variant); font-size: 14px; line-height: 21px; margin: 0; flex: 1; text-wrap: pretty; }
  .tag { font: 500 11px/16px var(--font-mono); text-transform: uppercase; letter-spacing: 0.4px; color: var(--accent); margin-top: 8px; }

  .icon {
    width: 32px; height: 32px; flex: none; display: grid; place-items: center; border-radius: var(--r-md);
    background: var(--surface); border: 1px solid var(--outline-variant); color: var(--accent);
  }
  .icon svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }

  .sub { font-size: 14px; margin: 4px 0 20px; }
  .flags { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .flags li { padding: 14px 16px; border-radius: var(--r-md); }
  .flags p, .privacy p { color: var(--on-surface-variant); font-size: 13px; line-height: 19px; margin: 8px 0 0; }
  .privacy { display: grid; gap: 12px; }
  .privacy li { padding: 14px 16px; border-radius: var(--r-md); display: flex; gap: 12px; align-items: flex-start; }
  .privacy h3 { font: 600 12px/16px var(--font-mono); text-transform: uppercase; letter-spacing: 0.4px; margin: 0; }
  .privacy p { margin-top: 4px; }

  .why { margin: 8px 0 0; max-width: 46rem; font-size: 15px; line-height: 24px; color: var(--on-surface-variant); }
</style>
