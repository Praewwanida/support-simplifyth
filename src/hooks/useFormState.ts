import { useState } from 'react';

/**
 * Generic useFormState hook.
 * Returns: [state, setState, handleChange, errors, setErrors]
 * handleChange supports:
 *  - DOM event (e.target.id/name => value)
 *  - (key: string, value: any) programmatic updates
 */
export default function useFormState<T>(initial: T) {
  const [state, setState] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleChange = (eOrKey: any, maybeValue?: any) => {
    // DOM event
    if (eOrKey && typeof eOrKey === 'object' && 'target' in eOrKey) {
      const el: any = eOrKey.target;
      const key = el.id || el.name;
      if (!key) return;
      const val = el.type === 'checkbox' ? el.checked : el.value;
      setState(prev => ({ ...(prev as any), [key]: val }));
      return;
    }

    // programmatic (key, value)
    if (typeof eOrKey === 'string') {
      setState(prev => ({ ...(prev as any), [eOrKey]: maybeValue }));
    }
  };

  return [state, setState, handleChange, errors, setErrors] as const;
}
