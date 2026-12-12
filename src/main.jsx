import { render } from 'preact';

import { App } from './app.jsx';
import { createStore } from './store.js';
import './style.css';
import './themes.css';

render(<App store={createStore()} />, document.getElementById('app'));
