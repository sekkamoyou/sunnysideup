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

  interface Props {
    decoded: DecodedConfig | null;
    mirror: MirrorSnapshot | null;
  }

  let { decoded, mirror }: Props = $props();

  const smoothingRows = [
    { bits: 0, label: smoothingLabelKo('off'), code: 'Ripple Control Off' },
    { bits: 1, label: smoothingLabelKo('on'), code: 'Ripple Control On' },
    { bits: 2, label: smoothingLabelKo('force-off'), code: 'Force Off' },
    { bits: 3, label: smoothingLabelKo('force-off-fallback'), code: 'Force Off (fallback)' },
  ] as const;

  const downshiftRows = [
    { bits: 0, label: downshiftLabelKo('default'), code: 'Default' },
    { bits: 1, label: downshiftLabelKo('medium-timer-only'), code: 'Medium Timer Only' },
    { bits: 2, label: downshiftLabelKo('force-off'), code: 'Force Off' },
    { bits: 3, label: downshiftLabelKo('light-timer-only'), code: 'Light Timer Only' },
  ] as const;

  const preservedRows = $derived(
    WIRED_8K_PRESERVED_BYTES.map((meta) => ({
      ...meta,
      current: mirror ? (mirror.canonicalFrame[meta.offset] ?? null) : null,
    })),
  );
</script>

<div class="ny-stack">
  <section class="ny-panel ny-material--layer" aria-label="필드 맵 안내">
    <h2 class="ny-section-title">wired-8k 필드 맵</h2>
    <p class="ny-caption ssu-muted">
      모든 오프셋은 Report ID를 포함한 정규 1,040바이트 프레임 기준이에요. [0..15]는 헤더, [16..1039]는
      1,024바이트 설정 페이로드예요. ‘보존’으로 표시된 필드는 원본 그대로 유지해야 하는 바이트예요. 이 앱은
      읽기 전용이라 값을 바꾸지 않아요.
    </p>
  </section>

  <section class="ny-panel ny-material--layer" aria-label="필드 맵 표">
    <div class="ssu-section-head">
      <h2 class="ny-section-title">필드별 정의와 현재 값</h2>
      <span class="ny-caption ssu-muted">단일 필드 맵 · {WIRED_8K_FIELD_MAP.length}개 항목</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
    <div class="ny-table-scroll" tabindex="0" role="region" aria-label="wired-8k 필드 맵 표">
      <table class="ny-table">
        <thead>
          <tr>
            <th scope="col">오프셋</th>
            <th scope="col">필드</th>
            <th scope="col" class="ssu-num">길이</th>
            <th scope="col">인코딩</th>
            <th scope="col">정책</th>
            <th scope="col">근거</th>
            <th scope="col">현재 값</th>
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

  <section class="ny-panel ny-material--layer" aria-label="명시 보존 바이트">
    <div class="ssu-section-head">
      <h2 class="ny-section-title">명시 보존 바이트</h2>
      <span class="ny-caption ssu-muted">[107], [112], [119], [126], [130] 포함</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
    <div class="ny-table-scroll" tabindex="0" role="region" aria-label="명시 보존 바이트 목록">
      <table class="ny-table">
        <thead>
          <tr>
            <th scope="col">오프셋</th>
            <th scope="col">식별자</th>
            <th scope="col">현재 값</th>
            <th scope="col">설명</th>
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
    <section class="ny-panel ny-material--layer" aria-label="27번 바이트 스무딩 비트">
      <div class="ssu-section-head">
        <h2 class="ny-section-title">[27] 스무딩 (bits 1:0)</h2>
        {#if decoded}
          <span class="ny-badge">현재 bits {decoded.smoothingBits} · {byteHex(decoded.byte27Raw)}</span>
        {/if}
      </div>
      <div class="ny-table-scroll">
        <table class="ny-table">
          <thead>
            <tr>
              <th scope="col" class="ssu-num">bits</th>
              <th scope="col">해석</th>
              <th scope="col">원문 표기</th>
              <th scope="col">현재</th>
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
                    <span class="ny-badge ny-badge--accent">현재</span>
                  {:else}
                    <span class="ssu-meta">—</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="ny-caption ssu-muted">
        상위 니블(bits 7:4)은 예약 비트로 보존해요. 실측 FW 0x0111은 raw 0x0A(스무딩 강제 끄기 + 다운시프트
        강제 끄기)예요.
      </p>
    </section>

    <section class="ny-panel ny-material--layer" aria-label="27번 바이트 CPI 다운시프트 비트">
      <div class="ssu-section-head">
        <h2 class="ny-section-title">[27] CPI 다운시프트 (bits 3:2)</h2>
        {#if decoded}
          <span class="ny-badge">현재 bits {decoded.cpiDownshiftBits}</span>
        {/if}
      </div>
      <div class="ny-table-scroll">
        <table class="ny-table">
          <thead>
            <tr>
              <th scope="col" class="ssu-num">bits</th>
              <th scope="col">해석</th>
              <th scope="col">원문 표기</th>
              <th scope="col">현재</th>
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
                    <span class="ny-badge ny-badge--accent">현재</span>
                  {:else}
                    <span class="ssu-meta">—</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="ny-caption ssu-muted">
        기존 도구처럼 [27]을 0/1 불리언으로 다루면 0x0A가 0x01로 덮여 설정이 망가집니다. 두 2비트 필드를
        나눠서 해석해요.
      </p>
    </section>
  </div>

  <section class="ny-panel ny-material--layer" aria-label="버튼 슬롯 제어 규칙">
    <div class="ssu-section-head">
      <h2 class="ny-section-title">버튼 테이블 8 × 7바이트 규칙</h2>
      <span class="ny-caption ssu-muted">물리 5버튼 + 보존 슬롯 3개</span>
    </div>
    <div class="ny-form-grid">
      <div class="ssu-subpanel">
        <h3 class="ny-feed-title">슬롯별 제어 의미</h3>
        <ul class="ssu-list">
          <li><strong>SPDT</strong> — 0xF0(GX Safe)와 0xF1(GX Speed)은 슬롯 0–1(왼쪽/오른쪽)에만 의미가 있어요.</li>
          <li><strong>멀티클릭</strong> — 0–25 값은 물리 5버튼(슬롯 0–4)에만 의미가 있어요.</li>
          <li><strong>휠 위/아래</strong> — 슬롯 6(01 01)은 휠 위, 슬롯 7(01 FF)은 휠 아래로 해석하고 제어 바이트 [119], [126]만 보존해요.</li>
          <li><strong>숨김 CPI 순환</strong> — 슬롯 5는 숨김 CPI 순환 레코드로, 제어 바이트 [112]와 숨김 CPI Loop 파라미터 [107]을 원본 그대로 보존해요.</li>
          <li><strong>멀티클릭 확인</strong> — [130]은 공식 도구의 주의 확인 값으로 보존해요.</li>
        </ul>
      </div>
      <div class="ssu-subpanel">
        <h3 class="ny-feed-title">현재 슬롯 해석</h3>
        {#if decoded}
          <div class="ny-table-scroll">
            <table class="ny-table">
              <thead>
                <tr>
                  <th scope="col" class="ssu-num">슬롯</th>
                  <th scope="col">이름</th>
                  <th scope="col">제어 해석</th>
                </tr>
              </thead>
              <tbody>
                {#each decoded.buttonSlots as slot (slot.slot)}
                  <tr>
                    <td class="ssu-num">{slot.slot}</td>
                    <td>
                      {buttonSlotNameKo(slot.name)}
                      {#if slot.preserved}
                        <span class="ny-badge ny-badge--warn ssu-ml-inline">보존</span>
                      {:else if slot.controlPreserved}
                        <span class="ny-badge ny-badge--warn ssu-ml-inline">제어 보존</span>
                      {/if}
                    </td>
                    <td>{buttonControlLabelKo(slot.control)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="ny-caption ssu-muted">설정을 읽으면 슬롯별 제어 해석이 표시돼요.</p>
        {/if}
      </div>
    </div>
  </section>
</div>
