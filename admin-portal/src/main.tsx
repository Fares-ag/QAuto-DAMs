import '@fontsource-variable/montserrat'
import './index.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { authStore } from '@/auth/auth-store'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetLiveCollections } from '@/data/live-collection'
import '@/lib/theme'

import { App } from './app'
import { router } from './router'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
})

authStore.start()
authStore.subscribe(() => {
  // Anything loaded for the previous session must not outlive it.
  if (authStore.getState().status !== 'granted') {
    resetLiveCollections()
    queryClient.clear()
  }
  // Re-run the route guards against the new session state.
  if (authStore.isSettled()) void router.invalidate()
})

const root = document.getElementById('root')
if (root === null) throw new Error('index.html is missing #root')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <App />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
