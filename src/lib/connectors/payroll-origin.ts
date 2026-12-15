/** Canonical verified domain of the existing Sales Payroll Vercel project.
 * Never follow a redirect while forwarding the bridge credential. */
export const PAYROLL_ORIGIN='https://salesops.practicescalingsystems.com';
export function payrollReportsEndpoint(){
 const configured=process.env.PAYROLL_REPORTS_ORIGIN?.trim()||PAYROLL_ORIGIN;
 const url=new URL(configured);
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||!['salesops.practicescalingsystems.com','payroll.practicescalingsystems.com'].includes(url.hostname))throw Error('Invalid Payroll report origin');
 return url.origin+'/api/brain/reports';
}
