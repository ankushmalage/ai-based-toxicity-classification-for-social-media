import requests

response = requests.post("http://127.0.0.1:5001/predict", json={"text": "you are stupid"})
print(response.json())

response = requests.post("http://127.0.0.1:5001/predict", json={"text": "you are amazing"})
print(response.json())
