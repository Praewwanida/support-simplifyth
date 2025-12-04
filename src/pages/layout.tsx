import React, { ReactNode } from 'react';
import Navbar from '../components/navbar'; // ensure the import path is correct
import styles from '../styles/layout.module.css'; // import CSS module

interface LayoutProps {
  children: ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  return (
    <div className={styles.layoutContainer}>
      <Navbar /> {/* Navbar (Sidebar) will be rendered here */}
      <main className={styles.mainContent}> {/* Content area occupies the remaining space */}
        {children}
      </main>
    </div>
  );
};

export default Layout;
