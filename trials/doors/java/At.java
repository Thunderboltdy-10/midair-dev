public class At { public static void main(String[] a) throws Exception { var v=com.sun.tools.attach.VirtualMachine.attach(a[0]); v.loadAgent(a[1],a[2]); v.detach(); } }
