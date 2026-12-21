<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import {
    WIRED_8K_FIELD_MAP,
    WIRED_8K_PRESERVED_BYTES,
    type DecodedConfig,
    type MirrorSnapshot,
  } from 'libyolk';
  import {
    buttonControlLabelKo,
    buttonSlotNameKo,
    byteHex,
    downshiftLabelKo,
    evidenceLabelKo,
    fieldCurrentValueKo,
    fieldLabelKo,
    fieldNoteKo,
    fieldOffsetRange,
    offsetLabel,
    smoothingLabelKo,
    writePolicyLabelKo,
  } from '../lib/format.js';
  import { t } from '../lib/i18n.js';

  interface Props {
    decoded: DecodedConfig | null;
    mirror: MirrorSnapshot | null;
  }

  let { decoded, mirror }: Props = $props();

  const smoothingRows = $derived([
    { bits: 0, label: smoothingLabelKo('off'), code: 'Ripple Control Off' },
    { bits: 1, label: smoothingLabelKo('on'), code: 'Ripple Control On' },
    { bits: 2, label: smoothingLabelKo('force-off'), code: 'Force Off' },
    { bits: 3, label: smoothingLabelKo('force-off-fallback'), code: 'Force Off (fallback)' },
  ] as const);

  const downshiftRows = $derived([
    { bits: 0, label: downshiftLabelKo('default'), code: 'Default' },
    { bits: 1, label: downshiftLabelKo('medium-timer-only'), code: 'Medium Timer Only' },
    { bits: 2, label: downshiftLabelKo('force-off'), code: 'Force Off' },
    { bits: 3, label: downshiftLabelKo('light-timer-only'), code: 'Light Timer Only' },
  ] as const);

  const preservedRows = $derived(
    WIRED_8K_PRESERVED_BYTES.map((meta) => ({
      ...meta,
      current: mirror ? (mirror.canonicalFrame[meta.offset] ?? null) : null,
    })),
  );
</script>

<div class="ny-stack">
  <section class="ny-panel ny-material--layer" aria-label={t('fm.introAria')}>
    <h2 class="ny-section-title">{t('fm.title')}</h2>
    <p class="ny-caption ssu-muted">{t('fm.intro')}</p>
  </section>

  <section class="ny-panel ny-material--layer" aria-label={t('fm.tableAria')}>
    <div class="ssu-section-head">
      <h2 class="ny-section-title">{t('fm.tableTitle')}</h2>
      <span class="ny-caption ssu-muted">{t('fm.tableCaption', { count: WIRED_8K_FIELD_MAP.length })}</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
    <div class="ny-table-scroll" tabindex="0" role="region" aria-label={t('fm.tableRegionAria')}>
      <table class="ny-table">
        <thead>
          <tr>
            <th scope="col">{t('fm.col.offset')}</th>
            <th scope="col">{t('fm.col.field')}</th>
            <th scope="col" class="ssu-num">{t('fm.col.length')}</th>
            <th scope="col">{t('fm.col.encoding')}</th>
            <th scope="col">{t('fm.col.policy')}</th>
            <th scope="col">{t('fm.col.evidence')}</th>
            <th scope="col">{t('fm.col.current')}</th>
          </tr>
        </thead>
        <tbody>
          {#each WIRED_8K_FIELD_MAP as field (field.id)}
            <tr>
              <td class="ssu-mono ssu-nowrap">{fieldOffsetRange(field)}</td>
              <td>
                <strong>{fieldLabelKo(field.id)}</strong>
                <span class="ssu-cell-note">{fieldNoteKo(field)}</span>
              </td>
              <td class="ssu-num">{field.length}</td>
              <td class="ssu-mono">{field.encoding}</td>
              <td>
                {#if field.writePolicy === 'preserve'}
                  <span class="ny-badge ny-badge--warn">{writePolicyLabelKo(field)}</span>
                {:else}
                  <span class="ny-badge">{writePolicyLabelKo(field)}</span>
                {/if}
              </td>
              <td class="ssu-nowrap">{evidenceLabelKo(field.evidence)}</td>
              <td class="ssu-mono">
                {decoded ? fieldCurrentValueKo(decoded, field.id) : '—'}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <section class="ny-panel ny-material--layer" aria-label={t('fm.preservedAria')}>
    <div class="ssu-section-head">
      <h2 class="ny-section-title">{t('fm.preservedTitle')}</h2>
      <span class="ny-caption ssu-muted">{t('fm.preservedCaption')}</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
    <div class="ny-table-scroll" tabindex="0" role="region" aria-label={t('fm.preservedListAria')}>
      <table class="ny-table">
        <thead>
          <tr>
            <th scope="col">{t('fm.col.offset')}</th>
            <th scope="col">{t('fm.col.identifier')}</th>
            <th scope="col">{t('fm.col.current')}</th>
            <th scope="col">{t('fm.col.description')}</th>
          </tr>
        </thead>
        <tbody>
          {#each preservedRows as row (row.offset)}
            <tr>
              <td class="ssu-mono ssu-nowrap">[{row.offset}] {offsetLabel(row.offset)}</td>
              <td class="ssu-mono">{row.id}</td>
              <td class="ssu-num">{row.current === null ? '—' : byteHex(row.current)}</td>
              <td>{row.note}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <div class="ny-form-grid">
    <section class="ny-panel ny-material--layer" aria-label={t('fm.smoothingAria')}>
      <div class="ssu-section-head">
        <h2 class="ny-section-title">{t('fm.smoothingTitle')}</h2>
        {#if decoded}
          <span class="ny-badge">{t('fm.currentBitsRaw', { bits: decoded.smoothingBits, raw: byteHex(decoded.byte27Raw) })}</span>
        {/if}
      </div>
      <div class="ny-table-scroll">
        <table class="ny-table">
          <thead>
            <tr>
              <th scope="col" class="ssu-num">{t('fm.col.bits')}</th>
              <th scope="col">{t('fm.col.interpretation')}</th>
              <th scope="col">{t('fm.col.original')}</th>
              <th scope="col">{t('perf.current')}</th>
            </tr>
          </thead>
          <tbody>
            {#each smoothingRows as row (row.bits)}
              <tr>
                <td class="ssu-num">{row.bits}</td>
                <td>{row.label}</td>
                <td class="ssu-mono">{row.code}</td>
                <td>
                  {#if decoded && decoded.smoothingBits === row.bits}
                    <span class="ny-badge ny-badge--accent">{t('perf.current')}</span>
                  {:else}
                    <span class="ssu-meta">—</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="ny-caption ssu-muted">{t('fm.smoothingNote')}</p>
    </section>

    <section class="ny-panel ny-material--layer" aria-label={t('fm.downshiftAria')}>
      <div class="ssu-section-head">
        <h2 class="ny-section-title">{t('fm.downshiftTitle')}</h2>
        {#if decoded}
          <span class="ny-badge">{t('fm.currentBits', { bits: decoded.cpiDownshiftBits })}</span>
        {/if}
      </div>
      <div class="ny-table-scroll">
        <table class="ny-table">
          <thead>
            <tr>
              <th scope="col" class="ssu-num">{t('fm.col.bits')}</th>
              <th scope="col">{t('fm.col.interpretation')}</th>
              <th scope="col">{t('fm.col.original')}</th>
              <th scope="col">{t('perf.current')}</th>
            </tr>
          </thead>
          <tbody>
            {#each downshiftRows as row (row.bits)}
              <tr>
                <td class="ssu-num">{row.bits}</td>
                <td>{row.label}</td>
                <td class="ssu-mono">{row.code}</td>
                <td>
                  {#if decoded && decoded.cpiDownshiftBits === row.bits}
                    <span class="ny-badge ny-badge--accent">{t('perf.current')}</span>
                  {:else}
                    <span class="ssu-meta">—</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="ny-caption ssu-muted">{t('fm.downshiftNote')}</p>
    </section>
  </div>

  <section class="ny-panel ny-material--layer" aria-label={t('fm.buttonsAria')}>
    <div class="ssu-section-head">
      <h2 class="ny-section-title">{t('fm.buttonsTitle')}</h2>
      <span class="ny-caption ssu-muted">{t('fm.buttonsCaption')}</span>
    </div>
    <div class="ny-form-grid">
      <div class="ssu-subpanel">
        <h3 class="ny-feed-title">{t('fm.slotRules')}</h3>
        <ul class="ssu-list">
          <li><strong>{t('fm.ruleSpdtLabel')}</strong> — {t('fm.ruleSpdtBody')}</li>
          <li><strong>{t('fm.ruleMulticlickLabel')}</strong> — {t('fm.ruleMulticlickBody')}</li>
          <li><strong>{t('fm.ruleWheelLabel')}</strong> — {t('fm.ruleWheelBody')}</li>
          <li><strong>{t('fm.ruleHiddenLabel')}</strong> — {t('fm.ruleHiddenBody')}</li>
          <li><strong>{t('fm.ruleAckLabel')}</strong> — {t('fm.ruleAckBody')}</li>
        </ul>
      </div>
      <div class="ssu-subpanel">
        <h3 class="ny-feed-title">{t('fm.currentSlots')}</h3>
        {#if decoded}
          <div class="ny-table-scroll">
            <table class="ny-table">
              <thead>
                <tr>
                  <th scope="col" class="ssu-num">{t('fm.col.slot')}</th>
                  <th scope="col">{t('fm.col.name')}</th>
                  <th scope="col">{t('fm.col.control')}</th>
                </tr>
              </thead>
              <tbody>
                {#each decoded.buttonSlots as slot (slot.slot)}
                  <tr>
                    <td class="ssu-num">{slot.slot}</td>
                    <td>
                      {buttonSlotNameKo(slot.name)}
                      {#if slot.preserved}
                        <span class="ny-badge ny-badge--warn ssu-ml-inline">{t('policy.preserve')}</span>
                      {:else if slot.controlPreserved}
                        <span class="ny-badge ny-badge--warn ssu-ml-inline">{t('fm.controlPreserved')}</span>
                      {/if}
                    </td>
                    <td>{buttonControlLabelKo(slot.control)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="ny-caption ssu-muted">{t('fm.emptySlots')}</p>
        {/if}
      </div>
    </div>
  </section>
</div>
