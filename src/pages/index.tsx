import React, { useState, useEffect } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import CustomAlert from '../components/customalert';
import * as api from '../utils/api';

// fallback small helper when api.apiFetch is not exported
const fallbackApiFetch = async (url: string, opts?: RequestInit) => {
  const res = await fetch(url, opts);
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Request failed: ${res.status} ${txt}`);
  }
  return res.json().catch(() => null);
};

const apiFetchSafe = async (url: string, opts?: RequestInit) => {
  try {
    const m = api as any;
    if (typeof m.apiFetch === 'function') return await m.apiFetch(url, opts);
  } catch (e) {
    console.warn('api.apiFetch threw, falling back to fetch:', e);
  }
  return await fallbackApiFetch(url, opts);
};

const normalizeSidSafe = (val: any) => {
  try {
    const m = api as any;
    if (typeof m.normalizeSid === 'function') return m.normalizeSid(val);
  } catch (e) {
    // ignore
  }
  return String(val ?? '');
};

const Customer = dynamic(() => import('./customer'), {
  ssr: false,
});

const Index: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [showAlert, setShowAlert] = useState(false);
  const router = useRouter();

  const togglePasswordVisibility = () => {
    setPasswordVisible((prev) => !prev);
  };

  const handleLogin = async () => {
    if (!username || !password) {
      setShowAlert(true);
      return;
    }
    try {
      // Use api.apiFetch when available; otherwise fall back to fetch
      const data = await apiFetchSafe('https://fastapi.simplifyth.com:8083/simad_auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      console.log('Login API Response Data:', data);

      if (data && data.role) {
        // store session as before
        sessionStorage.setItem('isAuthenticated', 'true');
        sessionStorage.setItem('roles', JSON.stringify(data.role));

        if (data.access_token) {
          sessionStorage.setItem('token', data.access_token);
          sessionStorage.setItem('access_token', data.access_token);
        } else if (data.token) {
          sessionStorage.setItem('token', data.token);
          sessionStorage.setItem('access_token', data.token);
        } else {
          const tempToken = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
          sessionStorage.setItem('token', tempToken);
          console.warn('[Login] No token from API, using temporary token:', tempToken);
        }

        const userInfo: any = { username, roles: data.role, loginTime: new Date().toISOString() };
        if (data.userId) {
          sessionStorage.setItem('userId', data.userId);
          userInfo.id = data.userId;
        } else {
          const tempUserId = `temp_${username}_${Date.now()}`;
          sessionStorage.setItem('userId', tempUserId);
          userInfo.id = tempUserId;
        }
        sessionStorage.setItem('user', JSON.stringify(userInfo));
        const isAdmin = Array.isArray(data.role) ? data.role.includes('admin') : false;
        sessionStorage.setItem('isAdmin', isAdmin.toString());
        if (data.sid) sessionStorage.setItem('sid', normalizeSidSafe(data.sid));
        else if (data.object_sid) sessionStorage.setItem('sid', normalizeSidSafe(data.object_sid));

        router.push('/home');
      } else {
        console.error('Login failed: unexpected response', data);
        setShowAlert(true);
      }
    } catch (error) {
      console.error('Login failed:', error);
      setShowAlert(true);
    }
  };

  const closeAlert = () => {
    setShowAlert(false);
  };

  return (
    <>
      <Head>
        <title>Simplify IT</title>
        <meta name="description" content="Simplify IT - Your go-to place for IT solutions and services." />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: '100vh',
          backgroundColor: 'white',
          padding: '1rem',
          textAlign: 'center',
        }}
      >
        <main
          style={{
            flex: '1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <img src="/company-logo.png" alt="Company Logo" style={{ width: '300px', marginBottom: '1rem' }} />
          
          <div style={{ marginTop: '1rem', width: '100%', maxWidth: '400px' }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin();
              }}
            >
              <input
                type="text"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  marginBottom: '0.5rem',
                  borderRadius: '9px',
                  border: '1px solid #ccc',
                }}
              />
              <div style={{ position: 'relative', width: '100%' }}>
                <input
                  type={passwordVisible ? 'text' : 'password'}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    borderRadius: '9px',
                    border: '1px solid #ccc',
                  }}
                />
                <button
                  type="button"
                  onClick={togglePasswordVisibility}
                  style={{
                    position: 'absolute',
                    right: '0.5rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {passwordVisible ? 'Hide' : 'Show'}
                </button>
              </div>
              <button
                type="submit"
                style={{
                  width: '20%',
                  padding: '0.5rem',
                  marginTop: '1rem',
                  backgroundColor: '#7BB92F',
                  color: 'white',
                  border: 'none',
                  borderRadius: '9px',
                  cursor: 'pointer',
                }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = 'black')}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = '#7BB92F')}
              >
                Login
              </button>
            </form>
            {showAlert && (
              <CustomAlert message="Invalid username or password!" onClose={closeAlert} />
            )}
          </div>
        </main>
        <footer
          style={{
            padding: '1rem',
            backgroundColor: '#FFFFFF',
            width: '100%',
            textAlign: 'center',
            position: 'relative',
            bottom: '0',
            fontSize: '0.75rem',
          }}
        >
          Support V.2 Simplify.com
        </footer>
      </div>
    </>
  );
};

export default Index;

