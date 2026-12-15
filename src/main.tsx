import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// @react-three/fiber v9 internally instantiates THREE.Clock which Three.js r183+ marks deprecated.
// Filter only that single upstream library deprecation message while keeping all other warnings intact.
const originalConsoleWarn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  if (
    typeof args[0] === 'string' &&
    args[0].includes('THREE.Clock: This module has been deprecated')
  ) {
    return;
  }
  originalConsoleWarn(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
