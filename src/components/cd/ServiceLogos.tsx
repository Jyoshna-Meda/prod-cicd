import React from 'react';
import { AppDependencyServiceType } from '../../types/appDependencies';

interface ServiceLogoProps {
  type: AppDependencyServiceType;
  className?: string;
}

export const ServiceLogo: React.FC<ServiceLogoProps> = ({ type, className = 'w-6 h-6' }) => {
  switch (type) {
    case 'postgresql':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="PostgreSQL logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#E0F2FE" />
          <path d="M16 7c-4.97 0-9 2.01-9 4.5S11.03 16 16 16s9-2.01 9-4.5S20.97 7 16 7Z" fill="#336791" />
          <path d="M7 11.5v5C7 18.99 11.03 21 16 21s9-2.01 9-4.5v-5" stroke="#336791" strokeWidth="2" fill="#E0F2FE" />
          <path d="M7 16.5v5C7 23.99 11.03 26 16 26s9-2.01 9-4.5v-5" stroke="#336791" strokeWidth="2" fill="none" />
          <ellipse cx="16" cy="11.5" rx="9" ry="4.5" fill="#336791" />
        </svg>
      );
    case 'mysql':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="MySQL logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#ECFEFF" />
          <path d="M8 21.5c2.2-6.2 7.5-10.5 14-10.5-1.2 1.8-1.5 3.6-.8 5.2-3.4.3-6.4 2.1-8.2 5.3H8Z" fill="#00758F" />
          <path d="M17.5 13c1.6-2 4.1-3.2 6.8-3 .2 2.4-.7 4.7-2.4 6.2" stroke="#F29111" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="19" cy="13.5" r="1" fill="#FFFFFF" />
        </svg>
      );
    case 'sqlserver':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="Microsoft SQL Server logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#FFF1F2" />
          <path d="M16 6.5l8.5 4.8v9.4L16 25.5l-8.5-4.8v-9.4L16 6.5Z" stroke="#CC2927" strokeWidth="1.8" fill="#FEE2E2" />
          <ellipse cx="16" cy="12" rx="5.5" ry="2.4" fill="#CC2927" />
          <path d="M10.5 12v4c0 1.33 2.46 2.4 5.5 2.4s5.5-1.07 5.5-2.4v-4" stroke="#CC2927" strokeWidth="1.6" />
          <path d="M10.5 16v3.5c0 1.33 2.46 2.4 5.5 2.4s5.5-1.07 5.5-2.4V16" stroke="#CC2927" strokeWidth="1.6" />
        </svg>
      );
    case 'mongodb':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="MongoDB logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#ECFDF5" />
          <path d="M16 5.5s5.8 5.4 5.8 12.1c0 4.3-2.6 7-5.8 8.3-3.2-1.3-5.8-4-5.8-8.3C10.2 10.9 16 5.5 16 5.5Z" fill="#13AA52" />
          <path d="M16 8.5v17.8" stroke="#0B6E35" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'redis':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="Redis logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#FEF2F2" />
          <path d="M16 8l9 4.2-9 4.2-9-4.2L16 8Z" fill="#DC382D" />
          <path d="M7 16.2l9 4.2 9-4.2" stroke="#B91C1C" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7 20.2l9 4.2 9-4.2" stroke="#DC382D" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="16" cy="12.2" r="1.3" fill="#FFFFFF" />
        </svg>
      );
    case 'kafka':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="Apache Kafka logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#F1F5F9" />
          <path d="M13 10.5v11M13 13.5l7.2-3.5M13 16h7.8M13 18.5l7.2 3.5" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
          <circle cx="13" cy="16" r="3" fill="#0F172A" />
          <circle cx="13" cy="8.5" r="2" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
          <circle cx="13" cy="23.5" r="2" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
          <circle cx="21.5" cy="9.5" r="2" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
          <circle cx="22.2" cy="16" r="2" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
          <circle cx="21.5" cy="22.5" r="2" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
        </svg>
      );
    case 'vault':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-label="HashiCorp Vault logo" fill="none">
          <rect width="32" height="32" rx="7" fill="#FFFBEB" />
          <path d="M8.5 8h15L16 25 8.5 8Z" fill="#111827" />
          <circle cx="16" cy="12.5" r="1.4" fill="#F59E0B" />
          <circle cx="13.5" cy="15.5" r="1.1" fill="#F59E0B" />
          <circle cx="18.5" cy="15.5" r="1.1" fill="#F59E0B" />
          <circle cx="16" cy="18.3" r="1.1" fill="#F59E0B" />
        </svg>
      );
  }
};
