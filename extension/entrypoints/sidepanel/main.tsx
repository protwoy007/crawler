import '@fontsource-variable/besley';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/atkinson-hyperlegible-mono';
import '../../../src/ui/tokens.css';
import '../../../src/ui/app.css';
import { createRoot } from 'react-dom/client';
import { SidePanelApp } from './App';

createRoot(document.getElementById('root')!).render(<SidePanelApp />);
