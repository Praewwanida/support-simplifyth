import '../styles/globals.css'; // import global rules
import type { AppProps } from 'next/app';
import { CaseProvider } from '../contexts/CaseContext';

function MyApp({ Component, pageProps }: AppProps) {
  return (
    <CaseProvider>
      <Component {...pageProps} />
    </CaseProvider>
  );
}

export default MyApp;
