"""Temperature extension. Uses binary records only. See THERMO.md."""
from fit import pairs, triples, psat, column, json, np, sys, least_squares, brentq
from pathlib import Path
import subprocess
data = {a["nPureOrMixtureDataNumber"]:a for a in json.load(open(sys.argv[1],encoding="utf-8"))["PureOrMixtureData"]}
a,b=np.zeros((3,3)),np.zeros((3,3))
def predict(x):
    def model(t):
        tau=b/t+a*(1-370/t)
        g=np.exp(-.30*tau)
        w=g/(x@g)
        v=x@(tau*w)
        return x*np.exp(v+(w*(tau-v))@x)*psat(t)
    t=brentq(lambda t:model(t).sum()-101.3,330,500)
    return t,model(t)/101.3
for m,i,j in [(9,1,0),(13,1,2),(15,0,2)]:
    rows=list(pairs(data,m,i,j))
    def cost(p):
        b[i,j],b[j,i],a[i,j],a[j,i]=p
        err=[]
        for x,t,y in rows:
            T,Y=predict(x)
            err.extend([T-t,100*(Y[i]-y[i])])
        return err+[p[2],p[3]]
    result=least_squares(cost,[0,0,0,0],bounds=([-3000,-3000,-3,-3],[3000,3000,3,3]))
    print(m,result.x,'MAE',np.abs(np.reshape(cost(result.x)[:-2],(-1,2))).mean(axis=0))
def matrix(m,name):
    return 'static const double '+name+'[NC][NC]={\n'+',\n'.join('    {'+','.join('%.10f'%n for n in row)+'}' for row in m)+'\n};\n'
if '--write' in sys.argv:
    Path('src/thermal.h').write_text('// Binary fit, tau = BT/T + AT*(1-370/T).\n'+matrix(b,'BT')+matrix(a,'AT'),encoding='utf-8',newline='\n')
if '--write' in sys.argv:
    sys.exit(0)
validation=list(triples(data))
err=[]
actual=json.loads(subprocess.check_output(['node','tests/vle.cjs','thermal'],input=json.dumps([list(x) for x,t,y in validation]).encode()))[0]
for idx,(x,t,y) in enumerate(validation):
    T,Y=predict(x)
    assert np.allclose(actual[idx],[T,*Y],rtol=0,atol=1e-6)
    err.append([T-t,*(Y-y)])
print('validation only',len(validation),np.mean(np.abs(err),axis=0))
