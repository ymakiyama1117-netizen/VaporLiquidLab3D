"""python tools/fit.py /path/to/j.jct.2013.08.020.json (NumPy, SciPy).
Read only the publisher-authorised ThermoML download. Never store data in git.
"""
import json
import sys
import numpy as np
from scipy.optimize import least_squares, brentq

def psat(t):
    a = 1 - t / 647.096
    b = [-7.85951783, 1.84408259, -11.7866497, 22.6807411, -15.9618719, 1.80122502]
    w = 22064*np.exp(647.096/t * sum(c*a**n for c,n in zip(b,[1,1.5,3,3.5,4,7.5])))
    f = np.clip((t-364.8)/1.83,0,1)
    e = 100*10**((1-f)*(5.24677-1598.673/(t-46.424))+f*(4.92531-1432.526/(t-61.819)))
    p = 100*10**(6.29523-3105.018/(t+6.101))
    return np.array([w,e,p])

def predict(x, B):
    def pp(t):
        tau = B/t
        g = np.exp(-.30*tau)
        w = g/(x@g)
        v = x@(tau*w)
        return x*np.exp(v+(w*(tau-v))@x)*psat(t)
    t = brentq(lambda t: pp(t).sum()-101.3,330,500)
    return t,pp(t)/101.3

def column(a,k):
    return [z['n'+k+'Value'] for z in sorted(a[{'Var':'VariableValue','Prop':'PropertyValue'}[k]], key=lambda z:z['n'+k+'Number'])]

def pairs(data,m,i,j):
    a,b = data[m]['NumValues'],data[m+1]['NumValues']
    assert len(a)==len(b)
    for r,s in zip(a,b):
        u, = column(r,'Var')
        assert column(s,'Var') == [u]
        v, = column(s,'Prop')
        x,y = np.zeros(3),np.zeros(3)
        x[i],x[j],y[i],y[j] = u,1-u,v,1-v
        yield x,column(r,'Prop')[0],y

def triples(data):
    for r in data[17]['NumValues']:
        t,e = column(r,'Var')
        w,yw,ye = column(r,'Prop')
        yield np.array([w,e,1-w-e]),t,np.array([yw,ye,1-yw-ye])

def report(rows,B):
    diff = []
    for x,t,y in rows:
        tp,yp = predict(x,B)
        diff.append([tp-t,*list(yp-y)])
    print(len(rows),'T range',np.min([r[1] for r in rows]),np.max([r[1] for r in rows]))
    print('MAE(T, water, EtOH, PDO)',np.mean(np.abs(diff),axis=0),'max',np.max(np.abs(diff),axis=0))

def main():
    with open(sys.argv[1], encoding='utf-8') as file:
        data = {s['nPureOrMixtureDataNumber']:s for s in json.load(file)['PureOrMixtureData']}
    B = np.zeros((3,3))
    for m,i,j in [(9,1,0),(13,1,2),(15,0,2)]:
        rows = list(pairs(data,m,i,j))
        def residual(p):
            B[i,j],B[j,i] = p
            err = []
            for x,t,y in rows:
                tp,yp = predict(x,B)
                err.extend([tp-t,100*(yp[i]-y[i])])
            return err
        fits = [least_squares(residual,start,bounds=(-3000,3000),ftol=1e-11)
                for start in [[450,-150],[-150,450],[0,0]]]
        residual(min(fits,key=lambda f:f.cost).x)
        report(rows,B)
    print('B (K) =',B)
    validation = list(triples(data))
    report(validation,B)
    print('ideal')
    report(validation,B*0)
    print('pure boiling points', [predict(x,B)[0] for x in np.eye(3)])
    if '--check' in sys.argv:
        # Compare compiled C to a separate Python implementation, without copying the dataset.
        import subprocess
        rows = validation+sum([list(pairs(data,*r)) for r in [(9,1,0),(13,1,2),(15,0,2)]],[])
        inputs = [x.tolist() for x,t,y in rows]+np.eye(3).tolist()
        actual = json.loads(subprocess.check_output(['node','tests/vle.cjs'],input=json.dumps(inputs).encode()))
        for mode in range(2):
            expected = [[t,*y] for t,y in (predict(np.array(x),B*(1-mode)) for x in inputs)]
            err = np.abs(np.array(expected)-actual[mode])
            print('wasm vs python max',mode,err.max(axis=0))
            assert err.max()<0.0003
if __name__=='__main__':
    main()
