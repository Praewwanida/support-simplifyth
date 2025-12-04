import React, { createContext, useState, useContext } from 'react';
import { CaseData as PageCaseData } from '../components/types';

interface CaseContextProps {
  cases: PageCaseData[];
  setCases: React.Dispatch<React.SetStateAction<PageCaseData[]>>;
}

const CaseContext = createContext<CaseContextProps | undefined>(undefined);

export const CaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cases, setCases] = useState<PageCaseData[]>([]);

  return (
    <CaseContext.Provider value={{ cases, setCases }}>
      {children}
    </CaseContext.Provider>
  );
};

export const useCaseContext = () => {
  const context = useContext(CaseContext);
  if (!context) {
    throw new Error("useCaseContext must be used within a CaseProvider");
  }
  return context;
};
