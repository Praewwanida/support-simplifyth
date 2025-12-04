
import Link from 'next/link';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import styles from '../styles/navbar.module.css';

const menuConfig = [
  {
    key: 'home',
    label: 'Home',
    href: '/home',
    icon: '/home.png',
    alt: 'Home',
  },
  {
    key: 'customer',
    label: 'Customer',
    href: '/customer',
    icon: '/customer.png',
    alt: 'Customer icon showing a person symbol in a simple modern style, used for navigating to the customer section of the application sidebar',
  },
  {
    key: 'case_management',
    label: 'Case Management',
    href: '/case_management',
    icon: '/customer-service.png',
    alt: 'Case Management',
  },
  {
    key: 'my_case',
    label: 'My Case',
    href: '/my_case',
    icon: '/analysis.png',
    alt: 'My Case',
  },
  {
    key: 'approve',
    label: 'Approve',
    href: '/approve',
    icon: '/badge.png',
    alt: 'Badge',
  },
  {
    key: 'scoring',
    label: 'Scoring',
    href: '/scoring',
    icon: '/scoring.png',
    alt: 'Scoring',
  },
];

const Navbar = () => {
  const [active, setActive] = useState<string>('');
  const [roles, setRoles] = useState<string[]>([]);
  const [visibleMenus, setVisibleMenus] = useState<typeof menuConfig>(menuConfig);
  const router = useRouter();

  // derive active item from current pathname (exact match or startsWith)
  useEffect(() => {
    const path = router.pathname || '';
    const matched = menuConfig.find(m => path === m.href || path.startsWith(m.href));
    setActive(matched ? matched.key : '');
  }, [router.pathname]);

  useEffect(() => {
    // Improved roles extraction: handle JSON wrappers, nested keys, comma strings and arrays.
    // Keep conservative default (no full-access grant) and log for debugging.
    const candidates = [
      localStorage.getItem('roles'),
      sessionStorage.getItem('roles'),
      localStorage.getItem('role'),
      sessionStorage.getItem('role'),
      localStorage.getItem('user'),
      sessionStorage.getItem('user'),
      localStorage.getItem('loginUser'),
      sessionStorage.getItem('loginUser'),
    ].filter(Boolean);

    const tryParse = (v: any): any => {
      if (v === null || v === undefined) return null;
      if (Array.isArray(v)) return v;
      if (typeof v === 'string') {
        try { return JSON.parse(v); } catch { return v; }
      }
      return v;
    };

    const findRolesInObject = (obj: any): string[] | null => {
      if (!obj || typeof obj !== 'object') return null;
      const keys = ['roles','role','rolesList','permissions','groups','roles_array','authorities'];
      for (const k of keys) {
        if (obj[k]) {
          if (Array.isArray(obj[k])) return obj[k].map((x:any)=>String(x).trim()).filter(Boolean);
          if (typeof obj[k] === 'string') return obj[k].split(',').map((s:string)=>s.trim()).filter(Boolean);
        }
      }
      for (const k of Object.keys(obj)) {
        try {
          const nested = obj[k];
          if (typeof nested === 'object') {
            const r = findRolesInObject(nested);
            if (r && r.length) return r;
          }
        } catch {}
      }
      return null;
    };

    let arr: string[] = [];
    for (const c of candidates) {
      const parsed = tryParse(c);
      if (!parsed) continue;
      if (Array.isArray(parsed)) { arr = parsed.map((x:any)=>String(x).trim()).filter(Boolean); break; }
      if (typeof parsed === 'string') { arr = parsed.split(',').map((s:string)=>s.trim()).filter(Boolean); if (arr.length) break; }
      if (typeof parsed === 'object') { const found = findRolesInObject(parsed); if (found && found.length) { arr = found; break; } }
    }
    console.debug('[Navbar] resolved roles ->', arr);
    setRoles(arr);
  }, []);

  useEffect(() => {
    // canonicalize role name (uppercase, normalize non-alphanum to underscore)
    const canonical = (r: string) => String(r || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

    // role -> allowed menu keys (exactly as requested)
    const roleMenuMap: Record<string, string[]> = {
      CASE_MANAGER: ['home', 'customer', 'case_management'],   // don't see my_case, approve, scoring
      SUPPORT_TEAM: ['home', 'customer', 'my_case'],          // don't see case_management, approve, scoring
      MGMT: ['home', 'customer'],                            // don't see case_management, my_case, approve, scoring
      APPROVAL: ['home', 'approve'],                         // only Home & Approve
      SCORER: ['home', 'scoring'],                           // only Home & Scoring
    };

    // if no roles found -> conservative fallback: minimal menus unless explicit admin flag
    if (!roles || roles.length === 0) {
      const isAdmin = (typeof window !== 'undefined') && (localStorage.getItem('isAdmin') === 'true' || sessionStorage.getItem('isAdmin') === 'true');
      const fallback = isAdmin ? menuConfig : menuConfig.filter(m => ['home'].includes(m.key)); // show only Home for unknown/no-role
      console.debug('[Navbar] no roles detected, isAdmin=', isAdmin, 'visible=', fallback.map(m=>m.key));
      setVisibleMenus(fallback);
      return;
    }

    // compute allowed set (union across multiple roles)
    const allowed = new Set<string>();
    for (const r of roles) {
      const rc = canonical(r);
      if (roleMenuMap[rc]) {
        roleMenuMap[rc].forEach(k => allowed.add(k));
      } else {
        // unknown role -> do NOT grant full access; only Home
        ['home'].forEach(k => allowed.add(k));
        console.warn(`[Navbar] unknown role "${r}" resolved as "${rc}", granting conservative access only (Home only)`);
      }
    }
    const filtered = menuConfig.filter(m => allowed.has(m.key));
    console.debug('[Navbar] visible menus computed for roles', roles, '->', filtered.map(m=>m.key));
    setVisibleMenus(filtered.length ? filtered : menuConfig.filter(m => ['home'].includes(m.key)));
  }, [roles]);

  const handleSetActive = (name: string) => {
    setActive(name.toLowerCase());
  };

  const handleLogout = () => {
    if (typeof window !== "undefined") {
      localStorage.removeItem('isAuthenticated');
      localStorage.removeItem('object_sid');
      localStorage.removeItem('roles');
      sessionStorage.removeItem('roles');
      router.push('/');
    }
  };

  return (
    <div className={styles.sidebar}>
      {visibleMenus.map(menu => (
        <div
          key={menu.key}
          className={`${styles.icon} ${active === menu.key ? styles.active : ''}`}
          data-title={menu.label}
          onClick={() => handleSetActive(menu.key)}
        >
          <Link href={menu.href}>
            <img src={menu.icon} alt={menu.alt} />
          </Link>
        </div>
      ))}
      <div
        className={`${styles.icon} ${active === 'logout' ? styles.active : ''}`}
        data-title="Logout"
        onClick={() => {
          handleSetActive('logout');
          handleLogout();
        }}
      >
        <img src="/logout.png" alt="Logout" />
      </div>
    </div>
  );
};

export default Navbar;


