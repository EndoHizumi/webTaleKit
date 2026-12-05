/*
 * fmod for static 32-bit builds: the i386 libm.a of some distributions lacks
 * it. x87 FPREM gives the exact remainder (what JavaScript's % needs).
 */
double fmod(double x, double y)
{
	long double r;
	__asm__ volatile("1: fprem\n\t"
			 "fnstsw %%ax\n\t"
			 "sahf\n\t"
			 "jp 1b"
			 : "=t"(r)
			 : "0"((long double)x), "u"((long double)y)
			 : "ax", "cc");
	return (double)r;
}
