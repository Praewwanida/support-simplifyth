import { useEffect, useState } from "react";
import { useRouter } from "next/router";

// เพิ่ม extends JSX.IntrinsicAttributes เพื่อแก้ Type Error
export function withRole<P extends JSX.IntrinsicAttributes>(
  Component: React.ComponentType<P>,
  allowedRoles: string[]
) {
  return function RoleProtected(props: P) {
    const router = useRouter();
    const [hasRole, setHasRole] = useState<boolean | null>(null);

    useEffect(() => {
      const roles = JSON.parse(localStorage.getItem("roles") || "[]");
      const found = roles.some((role: string) => allowedRoles.includes(role));
      setHasRole(found);
      if (!found) {
        router.replace("/"); // redirect to home or login
      }
    }, []);

    if (hasRole === null) return null; // ยังไม่รู้ผล ไม่แสดงอะไรเลย
    if (!hasRole) return null; // ไม่มีสิทธิ์ ไม่แสดงหน้า

    return <Component {...props} />;
  };
}

// เพิ่มฟังก์ชันสำหรับตรวจสอบ role เพื่อใช้ใน Navbar
export function userHasRole(allowedRoles: string[]): boolean {
  try {
    const roles = JSON.parse(localStorage.getItem("roles") || "[]");
    return roles.some((role: string) => allowedRoles.includes(role));
  } catch {
    return false;
  }
}
