import type { GetServerSideProps } from 'next';

export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: {
    destination: '/settings',
    permanent: false,
  },
});

export default function AppCenterRedirect() {
  return null;
}
