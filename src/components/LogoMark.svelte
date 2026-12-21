<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  interface Props {
    size?: number;
  }

  let { size = 40 }: Props = $props();
</script>

<span class="ssu-logo" style={`width:${size}px;height:${size}px`}>
  <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <g transform="translate(4.6 6.56)">
      <path
        class="ssu-logo__cloud"
        d="M17.583 0C25.396 0 31.021 5.813 31.021 13.125C31.021 20.313 25.396 25.313 18.208 25.313C14.271 25.313 12.396 27.813 7.583 27.813C2.396 27.813 -0.542 23.75 0.083 19.188C0.646 15.313 4.021 14.188 4.458 10.625C5.083 4.688 10.271 0 17.583 0Z"
        stroke-width="1"
      />
    </g>
    <g transform="translate(15.63 12.19)">
      <path
        class="ssu-logo__sun"
        d="M0 7.188C0 11.163 3.212 14.375 7.188 14.375C11.163 14.375 14.375 11.163 14.375 7.188C14.375 3.212 11.163 0 7.188 0C3.212 0 0 3.212 0 7.188Z"
        stroke-width="0.56"
      />
    </g>
    <g transform="translate(20.13 15.6)">
      <path
        class="ssu-logo__shine"
        d="M0 1.15C1 0.02 2.88 -0.29 4.25 0.27"
        stroke-width="1.31"
        stroke-linecap="round"
      />
    </g>
  </svg>
</span>

<style>
  .ssu-logo {
    display: inline-grid;
    place-items: center;
    flex: none;
    line-height: 0;
  }

  .ssu-logo svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .ssu-logo__cloud {
    fill: #ffffff;
    stroke: #cbd5e1;
  }

  .ssu-logo__sun {
    fill: #f59e0b;
    stroke: #d97706;
  }

  .ssu-logo__shine {
    fill: none;
    stroke: #fffbeb;
  }

  :global(:root[data-theme='dark']) .ssu-logo__cloud {
    fill: #f1f5f9;
    stroke: #f1f5f9;
  }

  :global(:root[data-theme='dark']) .ssu-logo__sun {
    fill: #fbbf24;
    stroke: #f59e0b;
  }
</style>
