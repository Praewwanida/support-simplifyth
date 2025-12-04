import { useRouter } from 'next/router';
import React, { useEffect, useState, ComponentType } from 'react';
import styles from '../styles/layout.module.css'; // เพิ่ม import css

const withAuth = <P extends object>(WrappedComponent: ComponentType<P>) => {
  const AuthComponent = (props: P) => {
    const router = useRouter();
    const [isVerified, setIsVerified] = useState(false);
    const [isChecking, setIsChecking] = useState(true);

    useEffect(() => {
      // ตรวจสอบให้แน่ใจว่า sessionStorage พร้อมใช้งาน (เฉพาะฝั่ง client)
      if (typeof window !== 'undefined') {
        console.log('[withAuth] 🔍 Checking authentication...');
        
        // ตรวจสอบหลายเงื่อนไข authentication
        const isAuthenticated = sessionStorage.getItem('isAuthenticated');
        const token = sessionStorage.getItem('token') || 
                     sessionStorage.getItem('access_token') ||
                     sessionStorage.getItem('authToken') ||
                     sessionStorage.getItem('jwt');
        const user = sessionStorage.getItem('user');
        
        console.log('[withAuth] 📋 Auth check results:', {
          isAuthenticated: isAuthenticated === 'true',
          hasToken: !!token,
          hasUser: !!user,
          currentPath: router.pathname
        });
        
        // ต้องมีทั้ง isAuthenticated flag และ token
        const isValidAuth = isAuthenticated === 'true' && !!token;
        
        if (!isValidAuth) {
          console.log('[withAuth] ❌ Authentication failed, redirecting to login...');
          // เพิ่ม delay เล็กน้อยเพื่อป้องกัน redirect loop
          setTimeout(() => {
            if (router.pathname !== '/') {
              router.replace('/');
            }
          }, 100);
        } else {
          console.log('[withAuth] ✅ Authentication successful');
          setIsVerified(true);
        }
        
        setIsChecking(false);
      }
    }, [router]);

    // แสดง loading หรือ spinner ขณะตรวจสอบ authentication
    if (isChecking) {
      return (
        <div className={styles.authLoading}>
          <div>🔍 กำลังตรวจสอบการเข้าสู่ระบบ...</div>
        </div>
      );
    }

    // หากยังไม่ได้ยืนยันตัวตน ไม่ต้อง render component ที่ถูกครอบ
    if (!isVerified) {
      return null;
    }

    return <WrappedComponent {...props} />;
  };

  // ตั้งชื่อ display name เพื่อให้ debug ง่ายขึ้น
  AuthComponent.displayName = `WithAuth(${WrappedComponent.displayName || WrappedComponent.name || 'Component'})`;

  return AuthComponent;
};

export default withAuth;
