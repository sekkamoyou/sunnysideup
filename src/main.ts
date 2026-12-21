// SPDX-License-Identifier: MPL-2.0
import 'pretendard-jp/dist/web/variable/pretendardvariable-jp-dynamic-subset.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { applyTheme, loadTheme } from './lib/theme.js';
import { applyDocumentLocale } from './lib/i18n.js';
import './styles/app.css';

applyTheme(loadTheme());
applyDocumentLocale();

const target = document.getElementById('app');
if (!target) {
  throw new Error('SunnySideUp: #app mount element not found');
}

mount(App, { target });
