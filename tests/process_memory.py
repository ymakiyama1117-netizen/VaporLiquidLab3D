import psutil,sys
children=psutil.Process(int(sys.argv[1])).children(recursive=True)
values=[]
for p in children:
    try:
        if p.pid!=psutil.Process().pid:
            values.append(p.memory_info().private)
    except psutil.Error:
        pass
print(sum(values),len(values))
