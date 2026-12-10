/**
 * Demo role-switcher credentials for local development and intentional showcase builds.
 * Vite removes this array from production bundles unless VITE_ENABLE_DEMO_MODE=true.
 */
export const DEMO_MODE_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_MODE === 'true';

export const DEMO_ACCOUNTS = DEMO_MODE_ENABLED
  ? [
      {
        role: 'PATIENT',
        name: 'Alice Johnson',
        email: 'patient.alice@bytemed.com',
        password: 'password123',
        label: 'Patient Alice',
        loginLabel: 'Patient Alice',
        badge: 'Patient',
        desc: 'Ask inquiries & book live consults',
        iconType: 'patient',
      },
      {
        role: 'DOCTOR',
        name: 'Dr. Eleanor Smith',
        email: 'doctor.smith@bytemed.com',
        password: 'password123',
        label: 'Dr. Smith',
        loginLabel: 'Dr. Smith (Master)',
        badge: 'Plus 8 Master',
        desc: 'Verified Doctor, Live Available',
        iconType: 'doctor',
      },
      {
        role: 'DOCTOR',
        name: 'Dr. Sarah Connor',
        email: 'doctor.pending@bytemed.com',
        password: 'password123',
        label: 'Dr. Connor',
        loginLabel: 'Dr. Connor (Pending)',
        badge: 'Pending Review',
        desc: 'Simulate Admin verification pipeline',
        iconType: 'pending',
      },
      {
        role: 'ADMIN',
        name: 'Admin Sarah',
        email: 'admin@bytemed.com',
        password: 'admin123',
        label: 'Admin Ops',
        loginLabel: 'Admin Sarah (Ops)',
        badge: 'Trust & Safety',
        desc: 'Verify doctors & moderate reports',
        iconType: 'admin',
      },
    ]
  : [];
