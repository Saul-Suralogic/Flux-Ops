import React from 'react'
import ReactDOM from 'react-dom/client'
import { ChakraProvider, extendTheme } from '@chakra-ui/react'
import App from './App'
import './styles/design-tokens.css'
import './styles/tailwind.css'
import './styles/theme.css'

const theme = extendTheme({
	fonts: { heading: 'Inter, system-ui, sans-serif', body: 'Inter, system-ui, sans-serif' },
})
const container = document.getElementById('root')!
try {
	ReactDOM.createRoot(container).render(
		<React.StrictMode>
			<ChakraProvider theme={theme}>
				<App />
			</ChakraProvider>
		</React.StrictMode>,
	)
} catch (err) {
	try {
		console.error('[renderer mount] render error', err)
		if (container) container.innerHTML = `<div style="font-family:system-ui,Inter,Arial;padding:24px;"><h2>Error al iniciar la interfaz</h2><pre style="white-space:pre-wrap;background:#fff6f6;padding:12px;border-radius:8px;color:#c0392b;">${String(err && (err as any).stack ? err.stack : err)}</pre><p>Revisa la consola de desarrollo (DevTools) o la terminal para más detalles.</p></div>`
	} catch (e) { /* ignore */ }
}
